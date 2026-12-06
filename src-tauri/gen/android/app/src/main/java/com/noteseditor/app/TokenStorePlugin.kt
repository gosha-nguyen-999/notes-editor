package com.noteseditor.app

import android.app.Activity
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.security.KeyStore
import java.security.MessageDigest
import java.security.UnrecoverableKeyException
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

@InvokeArg
class TokenSaveArgs {
    lateinit var accountKey: String
    lateinit var token: String
}

@InvokeArg
class TokenKeyArgs {
    lateinit var accountKey: String
}

@TauriPlugin
class TokenStorePlugin(private val activity: Activity) : Plugin(activity) {
    companion object {
        private const val KEYSTORE_PROVIDER = "AndroidKeyStore"
        private const val KEY_ALIAS = "notes-editor-token"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val IV_LENGTH_BYTES = 12
        private const val TAG_LENGTH_BITS = 128
    }

    private fun tokenFile(accountKey: String): File {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest(accountKey.toByteArray(Charsets.UTF_8))
        val hex = digest.joinToString("") { "%02x".format(it) }
        val dir = File(activity.filesDir, "tokens")
        return File(dir, "$hex.bin")
    }

    private fun getExistingKey(): SecretKey? {
        val ks = KeyStore.getInstance(KEYSTORE_PROVIDER)
        ks.load(null)
        return ks.getKey(KEY_ALIAS, null) as? SecretKey
    }

    private fun getOrCreateKey(): SecretKey {
        getExistingKey()?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE_PROVIDER)
        val spec = KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        generator.init(spec)
        return generator.generateKey()
    }

    @Command
    fun save(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(TokenSaveArgs::class.java)
            val key = getOrCreateKey()
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.ENCRYPT_MODE, key)
            val iv = cipher.iv
            val ciphertext = cipher.doFinal(args.token.toByteArray(Charsets.UTF_8))

            val target = tokenFile(args.accountKey)
            target.parentFile?.mkdirs()
            val tmp = File(target.parentFile, "${target.name}.tmp")
            val payload = ByteArray(iv.size + ciphertext.size)
            System.arraycopy(iv, 0, payload, 0, iv.size)
            System.arraycopy(ciphertext, 0, payload, iv.size, ciphertext.size)
            tmp.writeBytes(payload)
            if (!tmp.renameTo(target)) {
                target.writeBytes(payload)
                tmp.delete()
            }
            invoke.resolve()
        } catch (ex: Exception) {
            invoke.reject("Couldn't save token securely.")
        }
    }

    private fun isUnrecoverableTokenError(ex: Throwable): Boolean {
        var cur: Throwable? = ex
        while (cur != null) {
            if (
                cur is AEADBadTagException ||
                cur is KeyPermanentlyInvalidatedException ||
                cur is UnrecoverableKeyException
            ) {
                return true
            }
            cur = cur.cause
        }
        return false
    }

    @Command
    fun load(invoke: Invoke) {
        val args = try {
            invoke.parseArgs(TokenKeyArgs::class.java)
        } catch (_: Exception) {
            invoke.reject("Invalid token request.")
            return
        }
        val target = tokenFile(args.accountKey)
        try {
            val result = JSObject()
            if (!target.isFile) {
                result.put("token", org.json.JSONObject.NULL)
                invoke.resolve(result)
                return
            }

            val key = getExistingKey()
            if (key == null) {
                // Key gone (e.g. after backup restore): treat token as missing.
                target.delete()
                result.put("token", org.json.JSONObject.NULL)
                invoke.resolve(result)
                return
            }

            val payload = target.readBytes()
            if (payload.size <= IV_LENGTH_BYTES) {
                target.delete()
                result.put("token", org.json.JSONObject.NULL)
                invoke.resolve(result)
                return
            }

            val iv = payload.copyOfRange(0, IV_LENGTH_BYTES)
            val ciphertext = payload.copyOfRange(IV_LENGTH_BYTES, payload.size)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(TAG_LENGTH_BITS, iv))
            val plaintext = String(cipher.doFinal(ciphertext), Charsets.UTF_8)
            result.put("token", plaintext)
            invoke.resolve(result)
        } catch (ex: Exception) {
            if (isUnrecoverableTokenError(ex)) {
                // Key invalidated or ciphertext corrupted (e.g. after backup restore): delete and treat as missing.
                try {
                    target.delete()
                } catch (_: Exception) {
                }
                val result = JSObject()
                result.put("token", org.json.JSONObject.NULL)
                invoke.resolve(result)
            } else {
                // One-off Keystore failure: keep the saved token file and report the error.
                invoke.reject("Couldn't read saved token.")
            }
        }
    }

    @Command
    fun clear(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(TokenKeyArgs::class.java)
            val target = tokenFile(args.accountKey)
            if (target.exists()) {
                target.delete()
            }
            invoke.resolve()
        } catch (_: Exception) {
            invoke.reject("Couldn't clear token.")
        }
    }
}
