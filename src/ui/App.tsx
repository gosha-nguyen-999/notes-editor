import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ACCOUNT_PATH,
  accountKey,
  defaultDeviceName,
  googleAccountKey,
  parseAccount,
  serializeAccount,
  type Account,
} from "../core/account";
import { Autosaver } from "../core/autosave";
import {
  CONFLICTS_PATH,
  parseConflicts,
  resolveConflict,
  serializeConflicts,
  updateConflicts,
  type ConflictChoice,
  type StoredConflict,
} from "../core/conflicts";
import { DEMO_START_PAGE, seedDemoWorkspace } from "../core/demo-notes";
import {
  clearRecent,
  DEFAULT_SIDEBAR_WIDTH,
  type DeviceState,
  DeviceStateStore,
  emptyDeviceState,
  forgetInside,
  type PagePlace,
  placeOf,
  pruneToTree,
  recordRecent,
  remapInside,
  rememberPlace,
  removeRecent,
  serializeDeviceState,
  setExpanded as setDeviceExpanded,
  setLastPage as setDeviceLastPage,
  setSidebarWidth,
} from "../core/device-state";
import { canDropPage } from "../core/move-targets";
import {
  copyPageIconsInside,
  emptyPageIcons,
  forgetPageIconsInside,
  getPageIcon,
  type PageIconsData,
  PageIconsStore,
  prunePageIconsToTree,
  remapPageIconsInside,
  serializePageIcons,
  setPageIcon,
} from "../core/page-icons";
import {
  emptyFavorites,
  type FavoritesData,
  FavoritesStore,
  forgetFavoritesInside,
  isFavorite,
  pruneFavoritesToTree,
  recentPagesFromPlaces,
  remapFavoritesInside,
  serializeFavorites,
  toggleFavorite,
} from "../core/favorites";
import {
  emptyFoldState,
  type FoldKey,
  foldsOf,
  type FoldState,
  FoldStateStore,
  forgetFolds,
  pruneFolds,
  remapFolds,
  serializeFoldState,
  setPageFolds,
} from "../core/fold-state";
import type { FileSystem } from "../core/fs";
import {
  FileDriveSyncStore,
  createDriveHistorySource,
  runDriveSync,
} from "../core/gdrive-sync";
import { GitHubRemote } from "../core/github-remote";
import { GoogleAuthError, refreshAccessToken } from "../core/google-auth";
import { GoogleDriveClient } from "../core/google-drive";
import { displayRoot, longPaths } from "../core/long-paths";
import { mergeText } from "../core/merge";
import { NavHistory } from "../core/nav-history";
import { importNotionZip } from "../core/notion-import";
import { firstImportedPagePath } from "../core/notion-import-ui";
import { formatPageLink } from "../core/page-links";
import {
  countSubPages,
  dropInside,
  isSameOrInside,
  pageErrorMessage,
  remapPath,
  remapPaths,
} from "../core/page-paths";
import {
  joinPath,
  listSiblingNames,
  PageError,
  PageStore,
  splitPath,
  type TreeNode,
} from "../core/pages";
import {
  createPublicShare,
  deletePublicShare,
  emptyPublicShares,
  forgetPublicSharesInside,
  getPublicShare,
  normalizeWebAppUrl,
  prunePublicSharesToTree,
  type PublicSharesData,
  PublicSharesStore,
  remapPublicSharesInside,
  resolveEffectiveWebUrl,
  serializePublicShares,
  setPublicShare,
  setPublicSharesWebUrl,
  updatePublicShare,
} from "../core/public-shares";
import {
  LEAVE_SYNC_BUDGET_MS,
  reminderAfterLeave,
} from "../core/reminder";
import {
  classifyRepo,
  deviceEntryDue,
  deviceEntryPath,
  discardLocalPages,
  importFolderName,
  newDeviceId,
  parseDeviceEntry,
  planImport,
  purgeExpiredDiscarded,
  readDeviceEntries,
  serializeDeviceEntry,
  topLevelNamesFromPaths,
  type DeviceEntry,
  type StoredDeviceEntry,
} from "../core/second-device";
import {
  findMatches,
  type PageText,
  type Range,
  searchPages,
  type SearchResult,
} from "../core/search";
import { markdownToFormatted } from "../editor/copy-formatted";
import { resolvePageTarget } from "../editor/page-links-editor";
import {
  filterVisibleMatches,
  findInText,
  matchIndexFrom,
  replaceOne,
  stepIndex,
  type FindOptions,
} from "../editor/find-replace";
import {
  defaultSettings,
  parseSettings,
  SETTINGS_PATH,
  type Settings,
} from "../core/settings";
import {
  describeShortcutProblem,
  keyFromKeyboardEvent,
  resolveShortcuts,
  type Platform,
  type ResolvedShortcuts,
} from "../core/shortcuts";
import { isPagePath, scanLocal } from "../core/sync-plan";
import {
  runSync,
  RemoteError,
  summarizeDeletingPages,
  type SyncResult,
} from "../core/sync-run";
import {
  addLogEntry,
  logEntryFor,
  parseSyncLog,
  serializeSyncLog,
  shouldPauseAutoSync,
  SYNC_LOG_PATH,
  SyncScheduler,
  syncStatus,
  type LogEntry,
  type Trigger,
} from "../core/sync-status";
import { SyncStore } from "../core/sync-store";
import { Trash, type TrashItem } from "../core/trash";
import { expandTo, type NavKey, navigateTree } from "../core/tree-view";
import {
  buildPersonalPageHash,
  buildPersonalPageUrl,
  buildPublicShareUrl,
  parsePersonalPageHash,
  parsePublicShareHash,
} from "../core/web-links";
import {
  cancelQuit,
  cancelSyncReminder,
  clearToken,
  clearWebNotesStorage,
  confirmQuit,
  copyFormatted,
  copyText,
  deviceFileSystem,
  getDeviceHostname,
  getLegacyNotesRoot,
  getNotesRoot,
  getReminderPermission,
  isWebRuntime,
  loadToken,
  notesFileSystem,
  onInboxCaptured,
  onMainWindowHidden,
  onQuitRequested,
  openMainWindow,
  openNotificationSettings,
  pickAttachmentFiles,
  pickImageFiles,
  pickNotesFolder,
  pickNotionZipFile,
  registerCaptureShortcut,
  requestReminderPermission,
  resetWebStorage,
  scheduleSyncReminder,
  setNotesRoot,
} from "../platform";
import { isGisTokenExpired, parseWebGoogleToken } from "../platform/web-auth";
import { ChooseFolderScreen } from "./ChooseFolderScreen";
import { ConfirmDialog } from "./ConfirmDialog";
import { ConflictListDialog } from "./ConflictListDialog";
import { ConnectGitHubScreen } from "./ConnectGitHubScreen";
import {
  ConnectGoogleScreen,
  type GoogleOAuthClientConfig,
} from "./ConnectGoogleScreen";
import type { EditorHandle, EditorMatchHighlight } from "./Editor";
import { IconPicker } from "./IconPicker";
import { MoveDialog } from "./MoveDialog";
import { NameDialog } from "./NameDialog";
import { NotesFolderDialog } from "./NotesFolderDialog";
import { NotionImportDialog } from "./NotionImportDialog";
import { type InlineNameEdit, PageTree } from "./PageTree";
import { PageView } from "./PageView";
import { PublicNoteView } from "./PublicNoteView";
import { QuickSwitcher } from "./QuickSwitcher";
import { QuitOverlay } from "./QuitOverlay";
import { RowMenu } from "./RowMenu";
import {
  SecondDeviceDialog,
  type SecondDeviceChoice,
} from "./SecondDeviceDialog";
import { SearchPanel } from "./SearchPanel";
import { ShareDialog } from "./ShareDialog";
import { ShortcutCheatSheet } from "./ShortcutCheatSheet";
import { PageHistoryDialog } from "./PageHistoryDialog";
import { SyncLogDialog } from "./SyncLogDialog";
import { Toast } from "./Toast";
import { TrashView } from "./TrashView";
import { WelcomeScreen } from "./WelcomeScreen";
import "./App.css";

const NARROW_MEDIA = "(max-width: 699px)";
const TOAST_DURATION_MS = 6000;
const DEVICE_SAVE_DEBOUNCE_MS = 1000;
const SEARCH_DEBOUNCE_MS = 150;
const MAX_SEARCH_PAGES = 100;
const SYNC_ROOT_PATH = "sync-root.txt";
const REMINDER_ASKED_PATH = "reminder-asked.txt";
const ENV_DEFAULT_WEB_APP_URL = normalizeWebAppUrl(
  (import.meta.env.VITE_DEFAULT_WEB_APP_URL as string | undefined) ?? null,
);
const SAVE_ERROR_MESSAGE =
  "Couldn't save this page. Your text is kept and will be saved again.";

function flattenTreePaths(nodes: TreeNode[], out: string[] = []): string[] {
  for (const node of nodes) {
    out.push(node.path);
    if (node.children.length > 0) {
      flattenTreePaths(node.children, out);
    }
  }
  return out;
}

function setsMatchArray(set: ReadonlySet<string>, arr: readonly string[]): boolean {
  if (set.size !== arr.length) return false;
  for (const item of arr) {
    if (!set.has(item)) return false;
  }
  return true;
}

function isAndroidPlatform(): Platform {
  return typeof navigator !== "undefined" && /android/i.test(navigator.userAgent)
    ? "android"
    : "desktop";
}

function pageTitleFromPath(path: string): string {
  const idx = path.lastIndexOf("/");
  return idx === -1 ? path : path.slice(idx + 1);
}

function treeContains(nodes: TreeNode[], target: string): boolean {
  for (const node of nodes) {
    if (node.path === target) return true;
    if (node.children.length > 0 && treeContains(node.children, target)) {
      return true;
    }
  }
  return false;
}

function findNodeByPath(nodes: TreeNode[], target: string): TreeNode | null {
  for (const node of nodes) {
    if (node.path === target) return node;
    if (node.children.length > 0) {
      const found = findNodeByPath(node.children, target);
      if (found) return found;
    }
  }
  return null;
}

function collectSubtreeRels(nodes: TreeNode[], targetPath: string): string[] {
  const node = findNodeByPath(nodes, targetPath);
  if (!node) return [`${targetPath}.md`];
  return flattenTreePaths([node]).map((p) => `${p}.md`);
}

function errorText(err: unknown, fallback: string): string {
  if (typeof err === "string" && err.trim().length > 0) return err;
  if (err instanceof Error && err.message.trim().length > 0) return err.message;
  return fallback;
}

interface MenuState {
  path: string;
  anchor: { x: number; y: number } | null;
  fromPageHeader?: boolean;
}

type ConfirmState =
  | { kind: "trash"; path: string; name: string; subPageCount: number }
  | { kind: "delete-forever"; item: TrashItem }
  | { kind: "empty-trash"; count: number }
  | {
      kind: "sign-out";
      provider: "github";
      owner: string;
      repo: string;
      deviceName: string;
    }
  | {
      kind: "sign-out";
      provider: "google";
      email: string;
      deviceName: string;
    }
  | { kind: "reset-sync" }
  | {
      kind: "mass-delete";
      message: string;
      deletingPages: string[];
      uploadingCount: number;
    }
  | { kind: "take-theirs"; conflict: StoredConflict };

type SecondDeviceOrigin = "connect" | "reset" | "folder-changed";

interface PendingGitHubConnect {
  account: Extract<Account, { mode: "github" }>;
  previousAccount: Account | null;
}

type SecondDeviceFlow =
  | {
      stage: "checking";
      origin: SecondDeviceOrigin;
      candidate: Extract<Account, { mode: "github" }>;
      previousAccount: Account | null;
    }
  | {
      stage: "foreign";
      origin: SecondDeviceOrigin;
      candidate: Extract<Account, { mode: "github" }>;
      previousAccount: Account | null;
      remotePaths: string[];
      localPagePaths: string[];
    }
  | {
      stage: "choice";
      origin: SecondDeviceOrigin;
      candidate: Extract<Account, { mode: "github" }>;
      previousAccount: Account | null;
      remotePaths: string[];
      localPagePaths: string[];
      importFolder: string;
    };

type SetupStep =
  | "none"
  | "welcome"
  | "connect-google"
  | "connect-github"
  | "choose-folder"
  | "update-token";

interface ToastState {
  key: number;
  message: string;
  itemId?: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface PageMatchesState extends EditorMatchHighlight {
  path: string;
  query: string;
}

export default function App() {
  const fsRef = useRef<FileSystem | null>(null);
  if (!fsRef.current) {
    fsRef.current = notesFileSystem();
  }

  const storeRef = useRef<PageStore | null>(null);
  if (!storeRef.current) {
    storeRef.current = new PageStore(fsRef.current);
  }

  const trashRef = useRef<Trash | null>(null);
  if (!trashRef.current) {
    trashRef.current = new Trash(fsRef.current);
  }

  const deviceStoreRef = useRef<DeviceStateStore | null>(null);
  if (!deviceStoreRef.current) {
    deviceStoreRef.current = new DeviceStateStore(deviceFileSystem());
  }

  const favoritesStoreRef = useRef<FavoritesStore | null>(null);
  if (!favoritesStoreRef.current) {
    favoritesStoreRef.current = new FavoritesStore(fsRef.current);
  }

  const pageIconsStoreRef = useRef<PageIconsStore | null>(null);
  if (!pageIconsStoreRef.current) {
    pageIconsStoreRef.current = new PageIconsStore(fsRef.current);
  }

  const publicSharesStoreRef = useRef<PublicSharesStore | null>(null);
  if (!publicSharesStoreRef.current) {
    publicSharesStoreRef.current = new PublicSharesStore(fsRef.current);
  }

  const foldStoreRef = useRef<FoldStateStore | null>(null);
  if (!foldStoreRef.current) {
    foldStoreRef.current = new FoldStateStore(deviceFileSystem());
  }

  const peekStoreRef = useRef<FoldStateStore | null>(null);
  if (!peekStoreRef.current) {
    peekStoreRef.current = new FoldStateStore(deviceFileSystem(), "peeks.json");
  }

  const syncStoreRef = useRef<SyncStore | null>(null);
  if (!syncStoreRef.current) {
    syncStoreRef.current = new SyncStore(deviceFileSystem());
  }
  const driveSyncStoreRef = useRef<FileDriveSyncStore | null>(null);
  if (!driveSyncStoreRef.current) {
    driveSyncStoreRef.current = new FileDriveSyncStore(deviceFileSystem());
  }
  const googleTokenCacheRef = useRef<{
    email: string;
    accessToken: string;
    expiresAt: number;
  } | null>(null);
  const googleOAuthConfigRef = useRef<GoogleOAuthClientConfig | null>(null);
  const pendingGoogleConnectRef = useRef<{
    account: Extract<Account, { mode: "google" }>;
    isExisting: boolean;
  } | null>(null);
  const syncingRef = useRef(false);

  const [tree, setTree] = useState<TreeNode[]>([]);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [openPath, setOpenPath] = useState<string | null>(null);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [pageContent, setPageContent] = useState<string | null>(null);
  const [pageInitialPlace, setPageInitialPlace] = useState<PagePlace | null>(
    null,
  );
  const [pageInitialFolds, setPageInitialFolds] = useState<readonly FoldKey[]>(
    [],
  );
  const [pageInitialPeeks, setPageInitialPeeks] = useState<readonly FoldKey[]>(
    [],
  );
  const [loadVersion, setLoadVersion] = useState(0);
  const [pageError, setPageError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [narrow, setNarrow] = useState<boolean>(() =>
    typeof window !== "undefined"
      ? window.matchMedia(NARROW_MEDIA).matches
      : false,
  );

  const [trashItems, setTrashItems] = useState<TrashItem[]>([]);
  const [trashOpen, setTrashOpen] = useState(false);
  const [trashError, setTrashError] = useState<string | null>(null);
  const [trashBusy, setTrashBusy] = useState(false);

  const [menuState, setMenuState] = useState<MenuState | null>(null);
  const [nameEdit, setNameEdit] = useState<InlineNameEdit | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [nameBusy, setNameBusy] = useState(false);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [movePath, setMovePath] = useState<string | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [moveBusy, setMoveBusy] = useState(false);
  const [duplicateDialog, setDuplicateDialog] = useState<{
    path: string;
    subCount: number;
  } | null>(null);
  const [duplicateBusy, setDuplicateBusy] = useState(false);
  const [duplicateError, setDuplicateError] = useState<string | null>(null);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchViewingPage, setSearchViewingPage] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchFocusTrigger, setSearchFocusTrigger] = useState(0);
  const [pageMatches, setPageMatches] = useState<PageMatchesState | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [findShowReplace, setFindShowReplace] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [findReplacement, setFindReplacement] = useState("");
  const [findOptions, setFindOptions] = useState<FindOptions>({
    matchCase: false,
    wholeWord: false,
  });
  const [findMatchesList, setFindMatchesList] = useState<Range[]>([]);
  const [findActiveIndex, setFindActiveIndex] = useState(-1);
  const [findJumpSeq, setFindJumpSeq] = useState(0);
  const [findFocusTrigger, setFindFocusTrigger] = useState(0);
  const [findFocusTarget, setFindFocusTarget] = useState<"find" | "replace">(
    "find",
  );
  const [findDocVersion, setFindDocVersion] = useState(0);
  const findOpenRef = useRef(findOpen);
  findOpenRef.current = findOpen;
  const findQueryRef = useRef(findQuery);
  findQueryRef.current = findQuery;
  const findReplacementRef = useRef(findReplacement);
  findReplacementRef.current = findReplacement;
  const findOptionsRef = useRef(findOptions);
  findOptionsRef.current = findOptions;
  const findMatchesRef = useRef(findMatchesList);
  findMatchesRef.current = findMatchesList;
  const findActiveIndexRef = useRef(findActiveIndex);
  findActiveIndexRef.current = findActiveIndex;
  const findAnchorPosRef = useRef(0);
  const findSearchSeqRef = useRef(0);
  const lastComputedSearchSeqRef = useRef(0);
  const skipNextFindEffectRef = useRef(false);
  const [canNavBack, setCanNavBack] = useState(false);
  const [canNavForward, setCanNavForward] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [conflicts, setConflicts] = useState<StoredConflict[]>([]);
  const conflictsRef = useRef<StoredConflict[]>(conflicts);
  conflictsRef.current = conflicts;
  const [conflictListOpen, setConflictListOpen] = useState(false);
  const conflictListOpenRef = useRef(conflictListOpen);
  conflictListOpenRef.current = conflictListOpen;
  const [compareOpen, setCompareOpen] = useState(false);
  const compareOpenRef = useRef(compareOpen);
  compareOpenRef.current = compareOpen;
  const [compareLocalText, setCompareLocalText] = useState("");
  const [conflictBusy, setConflictBusy] = useState(false);
  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  const [syncing, setSyncing] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const pendingPathsRef = useRef<Set<string>>(new Set());
  const [lastError, setLastError] = useState<{
    message: string;
    needsToken: boolean;
  } | null>(null);
  const [syncLog, setSyncLog] = useState<LogEntry[]>([]);
  const syncLogRef = useRef<LogEntry[]>(syncLog);
  syncLogRef.current = syncLog;
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncLogOpen, setSyncLogOpen] = useState(false);
  const syncLogOpenRef = useRef(syncLogOpen);
  syncLogOpenRef.current = syncLogOpen;
  const [historyPath, setHistoryPath] = useState<string | null>(null);
  const [notionImportOpen, setNotionImportOpen] = useState(false);
  const historyPathRef = useRef(historyPath);
  historyPathRef.current = historyPath;
  const [quitOverlay, setQuitOverlay] = useState<
    "syncing" | "save-failed" | null
  >(null);
  const [quitBusy, setQuitBusy] = useState(false);
  const [remindersOff, setRemindersOff] = useState(false);
  const [devices, setDevices] = useState<StoredDeviceEntry[]>([]);
  const [folderChangedPaused, setFolderChangedPaused] = useState(false);
  const [secondDeviceFlow, setSecondDeviceFlow] =
    useState<SecondDeviceFlow | null>(null);
  const secondDeviceFlowRef = useRef<SecondDeviceFlow | null>(secondDeviceFlow);
  secondDeviceFlowRef.current = secondDeviceFlow;
  const [secondDeviceBusy, setSecondDeviceBusy] = useState(false);
  const [secondDeviceError, setSecondDeviceError] = useState<string | null>(
    null,
  );
  const pendingConnectRef = useRef<PendingGitHubConnect | null>(null);
  const gitHubSetupActiveRef = useRef(false);
  const skipNextStartupSyncRef = useRef(false);
  const handleSetupSyncForFolderRef = useRef<() => Promise<void>>(
    async () => {},
  );
  const reminderAskedRef = useRef(false);
  const androidLeaveRunningRef = useRef(false);
  const manualSyncPendingRef = useRef(false);
  const quietSuccessPendingRef = useRef(false);
  const allowMassDeleteNextRef = useRef(false);
  const activeSyncPromiseRef = useRef<Promise<void> | null>(null);
  const runAppSyncRef = useRef<() => Promise<void>>(async () => {});
  const markSavedPathRef = useRef<(relPath: string) => void>(() => {});
  const schedulerRef = useRef<SyncScheduler | null>(null);
  if (!schedulerRef.current) {
    const sched = new SyncScheduler(() => runAppSyncRef.current());
    sched.online = typeof navigator === "undefined" ? true : navigator.onLine;
    schedulerRef.current = sched;
  }
  const platform: Platform = isAndroidPlatform();
  const devicePlatform: "windows" | "android" =
    platform === "android" ? "android" : "windows";
  const [account, setAccount] = useState<Account | null>(null);
  const [deviceHostname, setDeviceHostname] = useState<string | null>(null);
  const [setupStep, setSetupStep] = useState<SetupStep>("none");
  const [pendingDeviceMode, setPendingDeviceMode] = useState(false);
  const [notesRoot, setNotesRootState] = useState<string | null>(null);
  const [rootReady, setRootReady] = useState(false);
  const [legacyNotesRoot, setLegacyNotesRoot] = useState<string | null>(null);
  const [rootGeneration, setRootGeneration] = useState(0);
  const [folderDialogOpen, setFolderDialogOpen] = useState(false);
  const [folderBusy, setFolderBusy] = useState(false);
  const [folderError, setFolderError] = useState<string | null>(null);
  const [demoBusy, setDemoBusy] = useState(false);
  const [publicShareId, setPublicShareId] = useState<string | null>(() =>
    isWebRuntime() && typeof window !== "undefined"
      ? parsePublicShareHash(window.location.hash)
      : null,
  );
  const [publicSharesData, setPublicSharesData] = useState<PublicSharesData>(
    () => emptyPublicShares(),
  );
  const publicSharesRef = useRef<PublicSharesData>(publicSharesData);
  publicSharesRef.current = publicSharesData;
  const publicSharesLoadedRef = useRef(false);
  const [shareDialogPath, setShareDialogPath] = useState<string | null>(null);
  const [shareBusy, setShareBusy] = useState(false);
  const [shareBusyAction, setShareBusyAction] = useState<
    "publish" | "update" | "remove" | null
  >(null);
  const [shareError, setShareError] = useState<string | null>(null);
  const pendingHashPathRef = useRef<string | null>(
    isWebRuntime() && typeof window !== "undefined"
      ? parsePersonalPageHash(window.location.hash)
      : null,
  );
  const notesRootRef = useRef<string | null>(notesRoot);
  notesRootRef.current = notesRoot;
  const setupStepRef = useRef<SetupStep>(setupStep);
  setupStepRef.current = setupStep;
  const folderDialogOpenRef = useRef(folderDialogOpen);
  folderDialogOpenRef.current = folderDialogOpen;
  const [settings, setSettings] = useState<Settings>(() => defaultSettings());
  const [favorites, setFavorites] = useState<FavoritesData>(() =>
    emptyFavorites(),
  );
  const favoritesRef = useRef<FavoritesData>(favorites);
  favoritesRef.current = favorites;
  const [pageIconsData, setPageIconsData] = useState<PageIconsData>(() =>
    emptyPageIcons(),
  );
  const pageIconsRef = useRef<PageIconsData>(pageIconsData);
  pageIconsRef.current = pageIconsData;
  const [iconPickerState, setIconPickerState] = useState<{
    path: string;
    anchor: { x: number; y: number } | null;
  } | null>(null);
  const [sidebarWidth, setSidebarWidthState] = useState<number>(
    DEFAULT_SIDEBAR_WIDTH,
  );
  const [placesTick, setPlacesTick] = useState(0);
  const [resolvedShortcuts, setResolvedShortcuts] = useState<ResolvedShortcuts>(
    () => resolveShortcuts({}, platform),
  );
  const [settingsProblems, setSettingsProblems] = useState<string[]>([]);
  const [cheatSheetOpen, setCheatSheetOpen] = useState(false);
  const resolvedShortcutsRef = useRef(resolvedShortcuts);
  resolvedShortcutsRef.current = resolvedShortcuts;
  const cheatSheetOpenRef = useRef(cheatSheetOpen);
  cheatSheetOpenRef.current = cheatSheetOpen;
  const lastWarningSigRef = useRef<string>("");

  const editorRef = useRef<EditorHandle | null>(null);
  const openPathRef = useRef<string | null>(null);
  openPathRef.current = openPath;

  const trashOpenRef = useRef<boolean>(trashOpen);
  trashOpenRef.current = trashOpen;

  const narrowRef = useRef<boolean>(narrow);
  narrowRef.current = narrow;

  const treeRef = useRef<TreeNode[]>(tree);
  treeRef.current = tree;

  const nameEditRef = useRef<InlineNameEdit | null>(nameEdit);
  nameEditRef.current = nameEdit;

  const confirmStateRef = useRef<ConfirmState | null>(confirmState);
  confirmStateRef.current = confirmState;

  const movePathRef = useRef<string | null>(movePath);
  movePathRef.current = movePath;
  const moveBusyRef = useRef(false);

  const switcherOpenRef = useRef<boolean>(switcherOpen);
  switcherOpenRef.current = switcherOpen;

  const searchOpenRef = useRef<boolean>(searchOpen);
  searchOpenRef.current = searchOpen;

  const searchViewingPageRef = useRef<boolean>(searchViewingPage);
  searchViewingPageRef.current = searchViewingPage;

  const searchQueryRef = useRef<string>(searchQuery);
  searchQueryRef.current = searchQuery;

  const pageMatchesRef = useRef<PageMatchesState | null>(pageMatches);
  pageMatchesRef.current = pageMatches;

  const searchCorpusRef = useRef<PageText[] | null>(null);
  const searchLoadSeqRef = useRef(0);
  const matchJumpSeqRef = useRef(0);
  const navHistoryRef = useRef<NavHistory>(new NavHistory());

  const syncNavFlags = useCallback(() => {
    setCanNavBack(navHistoryRef.current.canBack());
    setCanNavForward(navHistoryRef.current.canForward());
  }, []);

  const readSeqRef = useRef(0);
  const toastSeqRef = useRef(0);

  const deviceStateRef = useRef<DeviceState>(emptyDeviceState());
  const deviceLoadedRef = useRef(false);
  const deviceDirtyRef = useRef(false);
  const deviceSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deviceSavingRef = useRef<Promise<void> | null>(null);

  const foldStateRef = useRef<FoldState>(emptyFoldState());
  const foldLoadedRef = useRef(false);
  const foldDirtyRef = useRef(false);
  const foldSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const foldSavingRef = useRef<Promise<void> | null>(null);

  const peekStateRef = useRef<FoldState>(emptyFoldState());
  const peekLoadedRef = useRef(false);
  const peekDirtyRef = useRef(false);
  const peekSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const peekSavingRef = useRef<Promise<void> | null>(null);

  const autosaverRef = useRef<Autosaver | null>(null);
  if (!autosaverRef.current) {
    autosaverRef.current = new Autosaver({
      save: async (path, text) => {
        await storeRef.current!.write(path, text);
        setSaveError(null);
        markSavedPathRef.current(`${path}.md`);
      },
      onError: (path, err) => {
        console.error("Failed to save page:", path, err);
        setSaveError(SAVE_ERROR_MESSAGE);
      },
    });
  }

  // Sync narrow breakpoint with CSS (700px)
  useEffect(() => {
    const mq = window.matchMedia(NARROW_MEDIA);
    const onChange = (e: MediaQueryListEvent) => setNarrow(e.matches);
    setNarrow(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // Auto-dismiss toast after 6 seconds
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => {
      setToast((prev) => (prev && prev.key === toast.key ? null : prev));
    }, TOAST_DURATION_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  const flushDeviceState = useCallback(async (): Promise<void> => {
    if (deviceSaveTimerRef.current !== null) {
      clearTimeout(deviceSaveTimerRef.current);
      deviceSaveTimerRef.current = null;
    }
    if (!deviceLoadedRef.current) return;

    while (deviceSavingRef.current !== null) {
      await deviceSavingRef.current;
    }

    while (deviceDirtyRef.current) {
      const snapshot = deviceStateRef.current;
      deviceDirtyRef.current = false;
      const run = deviceStoreRef
        .current!.save(snapshot)
        .catch(() => {
          // Convenience data: ignore save failures silently
        })
        .finally(() => {
          if (deviceSavingRef.current === run) {
            deviceSavingRef.current = null;
          }
        });
      deviceSavingRef.current = run;
      await run;
    }
  }, []);

  const scheduleDeviceSave = useCallback(() => {
    if (!deviceLoadedRef.current) return;
    deviceDirtyRef.current = true;
    if (deviceSaveTimerRef.current !== null) {
      clearTimeout(deviceSaveTimerRef.current);
    }
    deviceSaveTimerRef.current = setTimeout(() => {
      deviceSaveTimerRef.current = null;
      void flushDeviceState();
    }, DEVICE_SAVE_DEBOUNCE_MS);
  }, [flushDeviceState]);

  const updateDeviceState = useCallback(
    (updater: (s: DeviceState) => DeviceState) => {
      if (!deviceLoadedRef.current) return;
      deviceStateRef.current = updater(deviceStateRef.current);
      scheduleDeviceSave();
    },
    [scheduleDeviceSave],
  );

  const flushFoldState = useCallback(async (): Promise<void> => {
    if (foldSaveTimerRef.current !== null) {
      clearTimeout(foldSaveTimerRef.current);
      foldSaveTimerRef.current = null;
    }
    if (!foldLoadedRef.current) return;

    while (foldSavingRef.current !== null) {
      await foldSavingRef.current;
    }

    while (foldDirtyRef.current) {
      const snapshot = foldStateRef.current;
      foldDirtyRef.current = false;
      const run = foldStoreRef
        .current!.save(snapshot)
        .catch(() => {
          // Convenience data: ignore save failures silently
        })
        .finally(() => {
          if (foldSavingRef.current === run) {
            foldSavingRef.current = null;
          }
        });
      foldSavingRef.current = run;
      await run;
    }
  }, []);

  const scheduleFoldSave = useCallback(() => {
    if (!foldLoadedRef.current) return;
    foldDirtyRef.current = true;
    if (foldSaveTimerRef.current !== null) {
      clearTimeout(foldSaveTimerRef.current);
    }
    foldSaveTimerRef.current = setTimeout(() => {
      foldSaveTimerRef.current = null;
      void flushFoldState();
    }, DEVICE_SAVE_DEBOUNCE_MS);
  }, [flushFoldState]);

  const updateFoldState = useCallback(
    (updater: (s: FoldState) => FoldState) => {
      if (!foldLoadedRef.current) return;
      foldStateRef.current = updater(foldStateRef.current);
      scheduleFoldSave();
    },
    [scheduleFoldSave],
  );

  const handleEditorFoldsChange = useCallback(
    (path: string, keys: FoldKey[]) => {
      updateFoldState((s) => setPageFolds(s, path, keys));
    },
    [updateFoldState],
  );

  const flushPeekState = useCallback(async (): Promise<void> => {
    if (peekSaveTimerRef.current !== null) {
      clearTimeout(peekSaveTimerRef.current);
      peekSaveTimerRef.current = null;
    }
    if (!peekLoadedRef.current) return;

    while (peekSavingRef.current !== null) {
      await peekSavingRef.current;
    }

    while (peekDirtyRef.current) {
      const snapshot = peekStateRef.current;
      peekDirtyRef.current = false;
      const run = peekStoreRef
        .current!.save(snapshot)
        .catch(() => {
          // Convenience data: ignore save failures silently
        })
        .finally(() => {
          if (peekSavingRef.current === run) {
            peekSavingRef.current = null;
          }
        });
      peekSavingRef.current = run;
      await run;
    }
  }, []);

  const schedulePeekSave = useCallback(() => {
    if (!peekLoadedRef.current) return;
    peekDirtyRef.current = true;
    if (peekSaveTimerRef.current !== null) {
      clearTimeout(peekSaveTimerRef.current);
    }
    peekSaveTimerRef.current = setTimeout(() => {
      peekSaveTimerRef.current = null;
      void flushPeekState();
    }, DEVICE_SAVE_DEBOUNCE_MS);
  }, [flushPeekState]);

  const updatePeekState = useCallback(
    (updater: (s: FoldState) => FoldState) => {
      if (!peekLoadedRef.current) return;
      peekStateRef.current = updater(peekStateRef.current);
      schedulePeekSave();
    },
    [schedulePeekSave],
  );

  const handleEditorPeeksChange = useCallback(
    (path: string, keys: FoldKey[]) => {
      updatePeekState((s) => setPageFolds(s, path, keys));
    },
    [updatePeekState],
  );

  const captureCurrentPlace = useCallback(() => {
    const currentOpen = openPathRef.current;
    if (currentOpen === null || trashOpenRef.current) return;
    const place = editorRef.current?.getPlace();
    if (!place) return;
    updateDeviceState((s) => rememberPlace(s, currentOpen, place));
  }, [updateDeviceState]);

  const handleEditorPlaceChange = useCallback(
    (path: string, place: PagePlace) => {
      updateDeviceState((s) => rememberPlace(s, path, place));
    },
    [updateDeviceState],
  );

  const handleEditorChange = useCallback((path: string, text: string) => {
    autosaverRef.current!.change(path, text);

    const corpus = searchCorpusRef.current;
    if (corpus) {
      const idx = corpus.findIndex((p) => p.path === path);
      if (idx !== -1) {
        corpus[idx] = { path, text };
      }
    }

    if (findOpenRef.current) {
      setFindDocVersion((v) => v + 1);
    }

    if (compareOpenRef.current && openPathRef.current === path) {
      setCompareLocalText(text);
    }

    const currentMatches = pageMatchesRef.current;
    if (currentMatches && currentMatches.path === path) {
      const nextMatches = findMatches(text, currentMatches.query);
      const nextActive =
        nextMatches.length === 0
          ? 0
          : Math.min(currentMatches.activeIndex, nextMatches.length - 1);
      setPageMatches({
        ...currentMatches,
        matches: nextMatches,
        activeIndex: nextActive,
      });
    }
  }, []);

  const flushBeforeAction = useCallback(async (): Promise<boolean> => {
    await autosaverRef.current!.flush();
    if (autosaverRef.current!.hasPending()) {
      setSaveError(SAVE_ERROR_MESSAGE);
      return false;
    }
    return true;
  }, []);

  const refreshTrashList = useCallback(async () => {
    try {
      const items = await trashRef.current!.list();
      setTrashItems(items);
    } catch {
      // Non-fatal background refresh
    }
  }, []);

  const openPage = useCallback(
    (
      path: string,
      opts?: {
        initialPlace?: PagePlace | null;
        recordLastPage?: boolean;
        replaceHistory?: boolean;
        fromSearch?: boolean;
        searchMatch?: { query: string; matchIndex: number | null };
      },
    ) => {
      if (opts?.recordLastPage !== false) {
        captureCurrentPlace();
      }

      const seq = ++readSeqRef.current;
      const wasOnTree = openPathRef.current === null && !trashOpenRef.current;
      const place =
        opts?.initialPlace !== undefined
          ? opts.initialPlace
          : placeOf(deviceStateRef.current, path);

      setSelectedPath(path);
      setExpanded((prev) => expandTo(path, prev));

      (async () => {
        await autosaverRef.current!.flush();
        if (readSeqRef.current !== seq) return;

        try {
          const text = await storeRef.current!.read(path);
          if (readSeqRef.current !== seq) return;

          if (narrowRef.current) {
            if (opts?.replaceHistory) {
              window.history.replaceState({ pageOpen: true, path }, "");
            } else if (opts?.fromSearch) {
              window.history.pushState(
                { pageOpen: true, fromSearch: true, path },
                "",
              );
            } else if (wasOnTree) {
              window.history.pushState({ pageOpen: true, path }, "");
            }
          }

          if (opts?.searchMatch) {
            const matches = findMatches(text, opts.searchMatch.query);
            if (matches.length > 0 && opts.searchMatch.matchIndex !== null) {
              const activeIndex = Math.min(
                Math.max(0, opts.searchMatch.matchIndex),
                matches.length - 1,
              );
              setPageMatches({
                path,
                query: opts.searchMatch.query,
                matches,
                activeIndex,
                jumpSeq: ++matchJumpSeqRef.current,
              });
            } else {
              setPageMatches(null);
            }
          } else {
            setPageMatches(null);
          }

          setTrashOpen(false);
          setOpenPath(path);
          setPageError(null);
          setPageContent(text);
          setPageInitialPlace(place);
          setPageInitialFolds(foldsOf(foldStateRef.current, path));
          setPageInitialPeeks(foldsOf(peekStateRef.current, path));
          setLoadVersion((v) => v + 1);
          navHistoryRef.current.visit(path);
          syncNavFlags();
          if (opts?.recordLastPage !== false) {
            updateDeviceState((s) =>
              recordRecent(
                rememberPlace(
                  setDeviceLastPage(s, path),
                  path,
                  place ?? { cursor: 0, scrollTop: 0 },
                ),
                path,
              ),
            );
            setPlacesTick((n) => n + 1);
          }
        } catch (err: unknown) {
          if (readSeqRef.current !== seq) return;
          if (err instanceof PageError && err.code === "not-found") {
            setTrashOpen(false);
            setOpenPath(null);
            setPageContent(null);
            setPageInitialPlace(null);
            setPageMatches(null);
            setPageError(null);
            updateDeviceState((s) => setDeviceLastPage(s, null));
            return;
          }
          console.error("Failed to open page:", err);
          if (narrowRef.current) {
            if (opts?.replaceHistory) {
              window.history.replaceState({ pageOpen: true, path }, "");
            } else if (opts?.fromSearch) {
              window.history.pushState(
                { pageOpen: true, fromSearch: true, path },
                "",
              );
            } else if (wasOnTree) {
              window.history.pushState({ pageOpen: true, path }, "");
            }
          }
          setTrashOpen(false);
          setOpenPath(path);
          setPageContent(null);
          setPageInitialPlace(null);
          setPageMatches(null);
          setPageError("Couldn't open this page.");
        }
      })();
    },
    [captureCurrentPlace, syncNavFlags, updateDeviceState],
  );

  const navigateHistory = useCallback(
    (direction: "back" | "forward") => {
      const history = navHistoryRef.current;
      if (direction === "back" && !history.canBack()) return;
      if (direction === "forward" && !history.canForward()) return;

      captureCurrentPlace();
      const seq = ++readSeqRef.current;

      (async () => {
        await autosaverRef.current!.flush();
        if (readSeqRef.current !== seq) return;

        const store = storeRef.current!;
        let target: string | null =
          direction === "back" ? history.back() : history.forward();
        syncNavFlags();

        while (target !== null) {
          try {
            const text = await store.read(target);
            if (readSeqRef.current !== seq) return;

            const place = placeOf(deviceStateRef.current, target);
            setSelectedPath(target);
            setExpanded((prev) => expandTo(target!, prev));
            setPageMatches(null);
            setTrashOpen(false);
            setOpenPath(target);
            setPageError(null);
            setPageContent(text);
            setPageInitialPlace(place);
            setPageInitialFolds(foldsOf(foldStateRef.current, target));
            setPageInitialPeeks(foldsOf(peekStateRef.current, target));
            setLoadVersion((v) => v + 1);
            updateDeviceState((s) =>
              rememberPlace(
                setDeviceLastPage(s, target),
                target!,
                place ?? { cursor: 0, scrollTop: 0 },
              ),
            );
            return;
          } catch (err: unknown) {
            if (readSeqRef.current !== seq) return;
            if (err instanceof PageError && err.code === "not-found") {
              const hadEarlier = history.canBack();
              history.forget(target);
              syncNavFlags();
              if (direction === "back") {
                target = hadEarlier ? history.current() : null;
              } else {
                target = history.forward();
                syncNavFlags();
              }
              continue;
            }
            console.error("Failed to open page from history:", err);
            setPageMatches(null);
            setTrashOpen(false);
            setOpenPath(target);
            setPageContent(null);
            setPageInitialPlace(null);
            setPageError("Couldn't open this page.");
            return;
          }
        }
      })();
    },
    [captureCurrentPlace, syncNavFlags, updateDeviceState],
  );

  const handleNavBack = useCallback(() => {
    navigateHistory("back");
  }, [navigateHistory]);

  const handleNavForward = useCallback(() => {
    navigateHistory("forward");
  }, [navigateHistory]);

  const openSearch = useCallback(
    (initialQuery?: string, opts?: { replaceHistory?: boolean }) => {
      setMenuState(null);
      setNameEdit(null);
      setNameError(null);
      setSwitcherOpen(false);

      const nextQuery =
        initialQuery !== undefined ? initialQuery : searchQueryRef.current;

      if (narrowRef.current && !searchOpenRef.current) {
        if (opts?.replaceHistory) {
          window.history.replaceState({ searchOpen: true }, "");
        } else {
          window.history.pushState({ searchOpen: true }, "");
        }
      }

      const wasOpen = searchOpenRef.current;
      setSearchOpen(true);
      setSearchViewingPage(false);
      if (initialQuery !== undefined) {
        setSearchQuery(initialQuery);
      }
      setSearchFocusTrigger((n) => n + 1);

      if (wasOpen && searchCorpusRef.current) {
        setSearchResults(
          searchPages(searchCorpusRef.current, nextQuery).slice(
            0,
            MAX_SEARCH_PAGES,
          ),
        );
        return;
      }

      const seq = ++searchLoadSeqRef.current;
      setSearchLoading(true);
      const paths = flattenTreePaths(treeRef.current);
      const store = storeRef.current!;

      (async () => {
        const liveOpenPath = openPathRef.current;
        const liveOpenText =
          liveOpenPath !== null && !trashOpenRef.current
            ? editorRef.current?.getText()
            : null;

        const toRead = paths.filter(
          (path) =>
            !(
              path === liveOpenPath &&
              liveOpenText !== null &&
              liveOpenText !== undefined
            ),
        );
        const diskTexts = await store.readMany(toRead);

        const corpus: PageText[] = [];
        for (const path of paths) {
          if (
            path === liveOpenPath &&
            liveOpenText !== null &&
            liveOpenText !== undefined
          ) {
            corpus.push({ path, text: liveOpenText });
          } else {
            const text = diskTexts.get(path);
            if (text !== undefined) {
              corpus.push({ path, text });
            }
          }
        }

        if (searchLoadSeqRef.current !== seq || !searchOpenRef.current) return;
        searchCorpusRef.current = corpus;
        setSearchLoading(false);
        setSearchResults(
          searchPages(corpus, searchQueryRef.current).slice(
            0,
            MAX_SEARCH_PAGES,
          ),
        );
      })();
    },
    [],
  );

  const closeSearch = useCallback(() => {
    if (!searchOpenRef.current) return;
    if (narrowRef.current && window.history.state?.searchOpen) {
      window.history.back();
      return;
    }
    searchLoadSeqRef.current++;
    searchCorpusRef.current = null;
    setSearchOpen(false);
    setSearchViewingPage(false);
    setSearchResults([]);
    setSearchLoading(false);
  }, []);

  const handleSearchTextFromSwitcher = useCallback(
    (query: string) => {
      const fromNarrowSwitcher =
        narrowRef.current && !!window.history.state?.switcherOpen;
      openSearch(query, { replaceHistory: fromNarrowSwitcher });
    },
    [openSearch],
  );

  const handleOpenSearchResult = useCallback(
    (path: string, matchIndex: number | null) => {
      const query = searchQueryRef.current;
      const fromNarrowSearch = narrowRef.current && searchOpenRef.current;

      if (fromNarrowSearch) {
        setSearchViewingPage(true);
      }

      if (!narrowRef.current) {
        closeSearch();
      }
      // If this exact page is already open and visible, jump to match without reloading
      if (
        path === openPathRef.current &&
        !trashOpenRef.current &&
        !fromNarrowSearch
      ) {
        const currentText = editorRef.current?.getText() ?? "";
        const matches = findMatches(currentText, query);
        if (matches.length > 0 && matchIndex !== null) {
          const activeIndex = Math.min(
            Math.max(0, matchIndex),
            matches.length - 1,
          );
          setPageMatches({
            path,
            query,
            matches,
            activeIndex,
            jumpSeq: ++matchJumpSeqRef.current,
          });
        } else {
          setPageMatches(null);
        }
        return;
      }

      openPage(path, {
        fromSearch: fromNarrowSearch,
        searchMatch: { query, matchIndex },
      });
    },
    [closeSearch, openPage],
  );

  const handleNextMatch = useCallback(() => {
    setPageMatches((prev) => {
      if (!prev || prev.matches.length === 0) return prev;
      return {
        ...prev,
        activeIndex: (prev.activeIndex + 1) % prev.matches.length,
        jumpSeq: ++matchJumpSeqRef.current,
      };
    });
  }, []);

  const handlePrevMatch = useCallback(() => {
    setPageMatches((prev) => {
      if (!prev || prev.matches.length === 0) return prev;
      return {
        ...prev,
        activeIndex:
          (prev.activeIndex - 1 + prev.matches.length) % prev.matches.length,
        jumpSeq: ++matchJumpSeqRef.current,
      };
    });
  }, []);

  const handleCloseMatches = useCallback(() => {
    setPageMatches(null);
  }, []);

  const showNoticeToast = useCallback(
    (
      message: string,
      action?: { label: string; onAction: () => void },
    ) => {
      setToast({
        key: ++toastSeqRef.current,
        message,
        actionLabel: action?.label,
        onAction: action?.onAction,
      });
    },
    [],
  );

  const warnIfLongPath = useCallback(
    (nextTree: TreeNode[], pagePath: string) => {
      if (platform !== "desktop" || isWebRuntime()) return;
      const root = notesRootRef.current;
      if (!root) return;
      const over = longPaths(root, collectSubtreeRels(nextTree, pagePath));
      if (over.length > 0) {
        showNoticeToast(
          `This page's file path is ${over[0].length} characters. Other Windows programs may not open it.`,
        );
      }
    },
    [platform, showNoticeToast],
  );

  const saveAccountToDisk = useCallback(async (next: Account) => {
    await deviceFileSystem().writeText(ACCOUNT_PATH, serializeAccount(next));
    setAccount(next);
  }, []);

  const beginGitHubSetupRef = useRef<
    (
      candidate: Extract<Account, { mode: "github" }>,
      opts: { origin: SecondDeviceOrigin; previousAccount: Account | null },
    ) => Promise<void>
  >(async () => {});

  const handleChooseDeviceOnly = useCallback(async () => {
    const devAccount: Account = {
      version: 1,
      mode: "device",
      deviceName: defaultDeviceName(devicePlatform, deviceHostname),
    };
    if (notesRootRef.current === null && platform === "desktop") {
      setPendingDeviceMode(true);
      setFolderError(null);
      setSetupStep("choose-folder");
      return;
    }
    try {
      await saveAccountToDisk(devAccount);
      setPendingDeviceMode(false);
      setSetupStep("none");
    } catch (err: unknown) {
      showNoticeToast(errorText(err, "Couldn't save account settings."));
    }
  }, [
    deviceHostname,
    devicePlatform,
    platform,
    saveAccountToDisk,
    showNoticeToast,
  ]);

  const finalizeGoogleConnection = useCallback(
    async (
      nextAccount: Extract<Account, { mode: "google" }>,
      isExisting: boolean,
    ) => {
      const deviceFs = deviceFileSystem();
      const deviceId =
        nextAccount.deviceId ?? accountRef.current?.deviceId ?? newDeviceId();
      const finalAccount: Extract<Account, { mode: "google" }> = {
        ...nextAccount,
        deviceId,
      };

      await driveSyncStoreRef.current!.reset();
      try {
        if ((await deviceFs.exists(CONFLICTS_PATH)) === "file") {
          await deviceFs.remove(CONFLICTS_PATH);
        }
      } catch {
        // Non-fatal
      }
      setConflicts([]);
      setCompareOpen(false);
      setConflictListOpen(false);

      skipNextStartupSyncRef.current = true;
      await saveAccountToDisk(finalAccount);
      accountRef.current = finalAccount;

      if (platform === "desktop" && notesRootRef.current !== null) {
        try {
          await deviceFs.writeText(
            SYNC_ROOT_PATH,
            `${displayRoot(notesRootRef.current)}\n`,
          );
        } catch {
          // Non-fatal
        }
      }

      setFolderChangedPaused(false);
      setLastError(null);
      setSetupStep("none");

      if (schedulerRef.current) {
        schedulerRef.current.paused = false;
        const isOnline =
          typeof navigator === "undefined" ? true : navigator.onLine;
        schedulerRef.current.online = isOnline;
        setOnline(isOnline);
      }

      showNoticeToast(
        isExisting
          ? "Connected to Google Drive."
          : `Created ${finalAccount.rootFolderName} folder in Google Drive.`,
      );
      schedulerRef.current?.trigger("start");
    },
    [platform, saveAccountToDisk, showNoticeToast],
  );

  const handleGoogleConnected = useCallback(
    async (
      nextAccount: Extract<Account, { mode: "google" }>,
      isExisting: boolean,
      oauthClient: GoogleOAuthClientConfig,
    ) => {
      googleOAuthConfigRef.current = oauthClient;
      googleTokenCacheRef.current = null;
      setPendingDeviceMode(false);
      setLastError(null);

      if (isWebRuntime() && accountRef.current?.mode === "demo") {
        await autosaverRef.current?.flush();
        await clearWebNotesStorage();
        readSeqRef.current++;
        setTree([]);
        setOpenPath(null);
        setPageContent(null);
        setPageInitialPlace(null);
        setPageError(null);
        setSelectedPath(null);
        pageIconsRef.current = emptyPageIcons();
        setPageIconsData(emptyPageIcons());
        publicSharesRef.current = emptyPublicShares();
        setPublicSharesData(emptyPublicShares());
      }

      if (notesRootRef.current === null && platform === "desktop") {
        pendingGoogleConnectRef.current = {
          account: nextAccount,
          isExisting,
        };
        setFolderError(null);
        setSetupStep("choose-folder");
      } else {
        await finalizeGoogleConnection(nextAccount, isExisting);
      }
    },
    [finalizeGoogleConnection, platform],
  );

  const handleGitHubConnected = useCallback(
    async (nextAccount: Extract<Account, { mode: "github" }>) => {
      const wasUpdate = setupStepRef.current === "update-token";
      const prevAccount = accountRef.current;
      const withId: Extract<Account, { mode: "github" }> = prevAccount?.deviceId
        ? { ...nextAccount, deviceId: prevAccount.deviceId }
        : nextAccount;

      if (wasUpdate) {
        await saveAccountToDisk(withId);
        accountRef.current = withId;
        setPendingDeviceMode(false);
        setLastError(null);
        if (schedulerRef.current) {
          schedulerRef.current.paused = false;
          const isOnline =
            typeof navigator === "undefined" ? true : navigator.onLine;
          schedulerRef.current.online = isOnline;
          setOnline(isOnline);
        }
        if (notesRootRef.current === null && platform === "desktop") {
          setFolderError(null);
          setSetupStep("choose-folder");
        } else {
          setSetupStep("none");
          showNoticeToast("GitHub token updated.");
          schedulerRef.current?.trigger("start");
        }
        return;
      }

      setPendingDeviceMode(false);
      setLastError(null);
      if (isWebRuntime() && prevAccount?.mode === "demo") {
        await autosaverRef.current?.flush();
        await clearWebNotesStorage();
        readSeqRef.current++;
        setTree([]);
        setOpenPath(null);
        setPageContent(null);
        setPageInitialPlace(null);
        setPageError(null);
        setSelectedPath(null);
        pageIconsRef.current = emptyPageIcons();
        setPageIconsData(emptyPageIcons());
        publicSharesRef.current = emptyPublicShares();
        setPublicSharesData(emptyPublicShares());
      }
      if (notesRootRef.current === null && platform === "desktop") {
        pendingConnectRef.current = {
          account: withId,
          previousAccount: prevAccount,
        };
        setFolderError(null);
        setSetupStep("choose-folder");
      } else {
        await beginGitHubSetupRef.current(withId, {
          origin: "connect",
          previousAccount: prevAccount,
        });
      }
    },
    [platform, saveAccountToDisk, showNoticeToast],
  );

  const handleChooseNotesFolder = useCallback(
    async (initialDir?: string | null) => {
      if (folderBusy) return;
      setFolderBusy(true);
      setFolderError(null);
      try {
        const picked = await pickNotesFolder(initialDir ?? null);
        if (!picked) return;

        if (notesRootRef.current !== null) {
          captureCurrentPlace();
          await autosaverRef.current!.flush();
          await Promise.all([
            flushDeviceState(),
            flushFoldState(),
            flushPeekState(),
          ]);
        }

        const chosen = await setNotesRoot(picked);

        if (pendingDeviceMode && account === null) {
          await saveAccountToDisk({
            version: 1,
            mode: "device",
            deviceName: defaultDeviceName(devicePlatform, deviceHostname),
          });
          setPendingDeviceMode(false);
        }

        // Reset view state cleanly so the startup loader reloads everything from the new folder
        readSeqRef.current++;
        searchLoadSeqRef.current++;
        searchCorpusRef.current = null;
        navHistoryRef.current = new NavHistory();
        syncNavFlags();
        lastWarningSigRef.current = "";
        deviceLoadedRef.current = false;
        foldLoadedRef.current = false;
        peekLoadedRef.current = false;

        setMenuState(null);
        setNameEdit(null);
        setNameError(null);
        setConfirmState(null);
        setConfirmError(null);
        setMovePath(null);
        setMoveError(null);
        setSwitcherOpen(false);
        setSearchOpen(false);
        setSearchViewingPage(false);
        setSearchResults([]);
        setFindOpen(false);
        setFindMatchesList([]);
        setFindActiveIndex(-1);
        setPageMatches(null);
        setTrashOpen(false);
        setTrashItems([]);
        setTrashError(null);
        setOpenPath(null);
        setSelectedPath(null);
        setPageContent(null);
        setPageInitialPlace(null);
        setPageError(null);
        setSaveError(null);
        setTree([]);
        setTreeError(null);
        setExpanded(new Set());
        setToast(null);
        setCompareOpen(false);
        setConflictListOpen(false);

        const pendingConnect = pendingConnectRef.current;
        if (pendingConnect !== null) {
          pendingConnectRef.current = null;
          gitHubSetupActiveRef.current = true;
        }
        const pendingGoogle = pendingGoogleConnectRef.current;
        if (pendingGoogle !== null) {
          pendingGoogleConnectRef.current = null;
        }

        setNotesRootState(chosen);
        notesRootRef.current = chosen;
        setLegacyNotesRoot(null);
        setFolderDialogOpen(false);
        setFolderError(null);
        setSetupStep("none");
        setRootGeneration((g) => g + 1);

        if (pendingConnect !== null) {
          void beginGitHubSetupRef.current(pendingConnect.account, {
            origin: "connect",
            previousAccount: pendingConnect.previousAccount,
          });
        } else if (pendingGoogle !== null) {
          void finalizeGoogleConnection(
            pendingGoogle.account,
            pendingGoogle.isExisting,
          );
        }
      } catch (err: unknown) {
        setFolderError(errorText(err, "Couldn't use that folder."));
      } finally {
        setFolderBusy(false);
      }
    },
    [
      account,
      captureCurrentPlace,
      deviceHostname,
      devicePlatform,
      flushDeviceState,
      flushFoldState,
      flushPeekState,
      folderBusy,
      pendingDeviceMode,
      saveAccountToDisk,
      syncNavFlags,
    ],
  );

  const loadSettingsFromDisk = useCallback(async () => {
    const fs = fsRef.current!;
    let rawText: string | null = null;
    try {
      if ((await fs.exists(SETTINGS_PATH)) === "file") {
        rawText = await fs.readText(SETTINGS_PATH);
      }
    } catch {
      rawText = null;
    }

    const { settings: nextSettings, warnings } = parseSettings(rawText);
    const resolved = resolveShortcuts(
      nextSettings.shortcuts[platform],
      platform,
    );
    const allProblems = [
      ...warnings,
      ...resolved.problems.map(describeShortcutProblem),
    ];

    setSettings(nextSettings);
    setResolvedShortcuts(resolved);
    setSettingsProblems(allProblems);

    const sig = JSON.stringify(allProblems);
    if (allProblems.length > 0 && sig !== lastWarningSigRef.current) {
      lastWarningSigRef.current = sig;
      const n = allProblems.length;
      showNoticeToast(
        n === 1
          ? "Settings: 1 problem. Press Ctrl+/ to see it."
          : `Settings: ${n} problems. Press Ctrl+/ to see them.`,
      );
    } else if (allProblems.length === 0) {
      lastWarningSigRef.current = "";
    }
  }, [platform, showNoticeToast]);

  const loadFavoritesFromDisk = useCallback(async () => {
    try {
      const loaded = await favoritesStoreRef.current!.load();
      favoritesRef.current = loaded;
      setFavorites(loaded);
    } catch {
      // Non-fatal
    }
  }, []);

  const loadPageIconsFromDisk = useCallback(async () => {
    try {
      const loaded = await pageIconsStoreRef.current!.load();
      pageIconsRef.current = loaded;
      setPageIconsData(loaded);
    } catch {
      // Non-fatal
    }
  }, []);

  const loadPublicSharesFromDisk = useCallback(async () => {
    try {
      const loaded = await publicSharesStoreRef.current!.load();
      publicSharesRef.current = loaded;
      publicSharesLoadedRef.current = true;
      setPublicSharesData(loaded);
    } catch {
      // Non-fatal
    }
  }, []);

  const accountRef = useRef<Account | null>(account);
  accountRef.current = account;

  const handleTryDemo = useCallback(async () => {
    if (!isWebRuntime() || demoBusy) return;
    setDemoBusy(true);
    try {
      await autosaverRef.current?.flush();
      await clearWebNotesStorage();
      await seedDemoWorkspace(notesFileSystem());

      const emptyDev = emptyDeviceState();
      const emptyFolds = emptyFoldState();
      const emptyPeeks = emptyFoldState();
      deviceStateRef.current = emptyDev;
      foldStateRef.current = emptyFolds;
      peekStateRef.current = emptyPeeks;
      await Promise.all([
        deviceStoreRef.current!.save(emptyDev).catch(() => {}),
        foldStoreRef.current!.save(emptyFolds).catch(() => {}),
        peekStoreRef.current!.save(emptyPeeks).catch(() => {}),
      ]);

      readSeqRef.current++;
      setOpenPath(null);
      setPageContent(null);
      setPageInitialPlace(null);
      setPageError(null);
      setSelectedPath(null);
      setTrashOpen(false);
      setTrashItems([]);
      setConflicts([]);
      setLastError(null);

      const demoAccount: Account = {
        version: 1,
        mode: "demo",
        deviceName: "Web browser",
      };
      await saveAccountToDisk(demoAccount);
      accountRef.current = demoAccount;
      setSetupStep("none");
      setRootGeneration((g) => g + 1);
    } catch (err: unknown) {
      showNoticeToast(errorText(err, "Couldn't start demo mode."));
    } finally {
      setDemoBusy(false);
    }
  }, [demoBusy, saveAccountToDisk, showNoticeToast]);

  const handleResetDemo = useCallback(async () => {
    if (!isWebRuntime() || demoBusy) return;
    setDemoBusy(true);
    try {
      await autosaverRef.current?.flush();
      await clearWebNotesStorage();
      const dataset = await seedDemoWorkspace(notesFileSystem());

      const emptyDev = emptyDeviceState();
      const emptyFolds = emptyFoldState();
      const emptyPeeks = emptyFoldState();
      deviceStateRef.current = emptyDev;
      foldStateRef.current = emptyFolds;
      peekStateRef.current = emptyPeeks;
      await Promise.all([
        deviceStoreRef.current!.save(emptyDev).catch(() => {}),
        foldStoreRef.current!.save(emptyFolds).catch(() => {}),
        peekStoreRef.current!.save(emptyPeeks).catch(() => {}),
      ]);

      const nextTree = await storeRef.current!.listTree();
      setTree(nextTree);
      setTreeError(null);
      setExpanded(new Set());
      setTrashOpen(false);
      setTrashItems([]);
      setConflicts([]);
      setLastError(null);
      publicSharesRef.current = emptyPublicShares();
      setPublicSharesData(emptyPublicShares());
      await loadFavoritesFromDisk();
      await loadPageIconsFromDisk();
      openPage(dataset.startPage, {
        initialPlace: null,
        recordLastPage: false,
      });
      showNoticeToast("Demo notes reset.");
    } catch (err: unknown) {
      showNoticeToast(errorText(err, "Couldn't reset demo notes."));
    } finally {
      setDemoBusy(false);
    }
  }, [
    demoBusy,
    loadFavoritesFromDisk,
    loadPageIconsFromDisk,
    openPage,
    showNoticeToast,
  ]);

  const refreshDevicesFromDisk = useCallback(async () => {
    const curAccount = accountRef.current;
    if (
      !curAccount ||
      curAccount.mode !== "github" ||
      notesRootRef.current === null
    ) {
      setDevices([]);
      return;
    }
    try {
      const list = await readDeviceEntries(fsRef.current!);
      const myId = curAccount.deviceId;
      list.sort((a, b) => {
        if (myId) {
          if (a.id === myId && b.id !== myId) return -1;
          if (b.id === myId && a.id !== myId) return 1;
        }
        const diff = Date.parse(b.entry.lastSync) - Date.parse(a.entry.lastSync);
        if (!Number.isNaN(diff) && diff !== 0) return diff;
        return a.entry.name.localeCompare(b.entry.name);
      });
      setDevices(list);
    } catch {
      // Keep current list on transient read failure
    }
  }, []);

  const refreshPendingFromDisk = useCallback(async () => {
    const curAccount = accountRef.current;
    if (
      !curAccount ||
      (curAccount.mode !== "github" && curAccount.mode !== "google") ||
      notesRootRef.current === null
    ) {
      pendingPathsRef.current = new Set();
      setPendingCount(0);
      return;
    }
    try {
      if (curAccount.mode === "google") {
        const [state, local] = await Promise.all([
          driveSyncStoreRef.current!.load(curAccount.rootFolderId),
          scanLocal(fsRef.current!),
        ]);
        const pending = new Set<string>();
        if (state === null) {
          for (const p of Object.keys(local)) pending.add(p);
        } else {
          for (const [p, sha] of Object.entries(local)) {
            if (state.files[p]?.localSha !== sha) pending.add(p);
          }
          for (const p of Object.keys(state.files)) {
            if (local[p] === undefined) pending.add(p);
          }
        }
        pendingPathsRef.current = pending;
        setPendingCount(pending.size);
        return;
      }
      const [state, local] = await Promise.all([
        syncStoreRef.current!.load(curAccount.branch),
        scanLocal(fsRef.current!),
      ]);
      const pending = new Set<string>();
      if (state === null) {
        for (const p of Object.keys(local)) pending.add(p);
      } else {
        for (const [p, sha] of Object.entries(local)) {
          if (state.files[p] !== sha) pending.add(p);
        }
        for (const p of Object.keys(state.files)) {
          if (local[p] === undefined) pending.add(p);
        }
      }
      pendingPathsRef.current = pending;
      setPendingCount(pending.size);
    } catch {
      // Keep current pending count on transient read failure
    }
  }, []);

  const notifyStructuralChange = useCallback(() => {
    const mode = accountRef.current?.mode;
    if (mode !== "github" && mode !== "google") return;
    void refreshPendingFromDisk().then(() => {
      schedulerRef.current?.trigger("edit");
    });
  }, [refreshPendingFromDisk]);

  const updateFavorites = useCallback(
    (
      updater: (data: FavoritesData) => FavoritesData,
      options?: { notifySync?: boolean },
    ) => {
      const prev = favoritesRef.current;
      const next = updater(prev);
      if (serializeFavorites(next) === serializeFavorites(prev)) return;
      favoritesRef.current = next;
      setFavorites(next);
      void favoritesStoreRef.current!.save(next).catch(() => {});
      if (options?.notifySync !== false) {
        notifyStructuralChange();
      }
    },
    [notifyStructuralChange],
  );

  const handleToggleFavorite = useCallback(
    (path: string) => {
      updateFavorites((d) => toggleFavorite(d, path));
    },
    [updateFavorites],
  );

  const updatePageIcons = useCallback(
    (
      updater: (data: PageIconsData) => PageIconsData,
      options?: { notifySync?: boolean },
    ) => {
      const prev = pageIconsRef.current;
      const next = updater(prev);
      if (serializePageIcons(next) === serializePageIcons(prev)) return;
      pageIconsRef.current = next;
      setPageIconsData(next);
      void pageIconsStoreRef.current!.save(next).catch(() => {});
      if (options?.notifySync !== false) {
        notifyStructuralChange();
      }
    },
    [notifyStructuralChange],
  );

  const handleSetPageIcon = useCallback(
    (path: string, icon: string | null) => {
      updatePageIcons((d) => setPageIcon(d, path, icon));
    },
    [updatePageIcons],
  );

  const handleOpenIconPicker = useCallback(
    (path: string, anchor: { x: number; y: number } | null) => {
      setMenuState(null);
      setIconPickerState({ path, anchor });
    },
    [],
  );

  const updatePublicShares = useCallback(
    (
      updater: (data: PublicSharesData) => PublicSharesData,
      options?: { notifySync?: boolean },
    ) => {
      const prev = publicSharesRef.current;
      const next = updater(prev);
      if (serializePublicShares(next) === serializePublicShares(prev)) return;
      publicSharesRef.current = next;
      setPublicSharesData(next);
      void publicSharesStoreRef.current!.save(next).catch(() => {});
      if (options?.notifySync !== false) {
        notifyStructuralChange();
      }
    },
    [notifyStructuralChange],
  );

  const getEffectiveWebUrl = useCallback((): string | null => {
    return resolveEffectiveWebUrl({
      isWeb: isWebRuntime(),
      currentHref: typeof window !== "undefined" ? window.location.href : null,
      syncedWebUrl: publicSharesRef.current.webUrl ?? null,
      defaultWebUrl: ENV_DEFAULT_WEB_APP_URL,
    });
  }, []);

  const handleSaveWebUrl = useCallback(
    (nextUrl: string) => {
      updatePublicShares((d) => setPublicSharesWebUrl(d, nextUrl));
      setShareError(null);
      showNoticeToast("Web app URL saved.");
    },
    [showNoticeToast, updatePublicShares],
  );

  const handleOpenShare = useCallback(
    async (path: string) => {
      const curMode = accountRef.current?.mode;
      if (!isWebRuntime() && curMode !== "google" && curMode !== "github") {
        return;
      }
      setMenuState(null);
      setNameEdit(null);
      setNameError(null);
      await flushBeforeAction();
      setShareError(null);
      setShareDialogPath(path);
    },
    [flushBeforeAction],
  );

  const handleMakePublic = useCallback(async () => {
    const targetPath = shareDialogPath;
    if (!targetPath || shareBusy) return;
    const baseUrl = isWebRuntime()
      ? undefined
      : (getEffectiveWebUrl() ?? undefined);
    if (!isWebRuntime() && !baseUrl) {
      setShareError("Set your web app URL above first.");
      return;
    }
    setShareBusy(true);
    setShareBusyAction("publish");
    setShareError(null);
    try {
      await flushBeforeAction();
      const markdown = await storeRef.current!.read(targetPath);
      const title = pageTitleFromPath(targetPath);
      const icon = getPageIcon(pageIconsRef.current, targetPath);
      const created = await createPublicShare({
        baseUrl,
        title,
        icon,
        markdown,
      });
      updatePublicShares((d) => setPublicShare(d, targetPath, created));
      showNoticeToast("Public link created.");
    } catch (err: unknown) {
      setShareError(errorText(err, "Couldn't create public link."));
    } finally {
      setShareBusy(false);
      setShareBusyAction(null);
    }
  }, [
    flushBeforeAction,
    getEffectiveWebUrl,
    shareBusy,
    shareDialogPath,
    showNoticeToast,
    updatePublicShares,
  ]);

  const handleUpdatePublic = useCallback(async () => {
    const targetPath = shareDialogPath;
    if (!targetPath || shareBusy) return;
    const existing = getPublicShare(publicSharesRef.current, targetPath);
    if (!existing) return;
    const baseUrl = isWebRuntime()
      ? undefined
      : (getEffectiveWebUrl() ?? undefined);
    if (!isWebRuntime() && !baseUrl) {
      setShareError("Set your web app URL above first.");
      return;
    }
    setShareBusy(true);
    setShareBusyAction("update");
    setShareError(null);
    try {
      await flushBeforeAction();
      const markdown = await storeRef.current!.read(targetPath);
      const title = pageTitleFromPath(targetPath);
      const icon = getPageIcon(pageIconsRef.current, targetPath);
      const updated = await updatePublicShare({
        baseUrl,
        id: existing.id,
        editToken: existing.editToken,
        title,
        icon,
        markdown,
      });
      updatePublicShares((d) =>
        setPublicShare(d, targetPath, {
          ...existing,
          updatedAt: updated.updatedAt,
        }),
      );
      showNoticeToast("Public link updated.");
    } catch (err: unknown) {
      setShareError(errorText(err, "Couldn't update public link."));
    } finally {
      setShareBusy(false);
      setShareBusyAction(null);
    }
  }, [
    flushBeforeAction,
    getEffectiveWebUrl,
    shareBusy,
    shareDialogPath,
    showNoticeToast,
    updatePublicShares,
  ]);

  const handleTurnOffPublic = useCallback(async () => {
    const targetPath = shareDialogPath;
    if (!targetPath || shareBusy) return;
    const existing = getPublicShare(publicSharesRef.current, targetPath);
    if (!existing) return;
    const baseUrl = isWebRuntime()
      ? undefined
      : (getEffectiveWebUrl() ?? undefined);
    if (!isWebRuntime() && !baseUrl) {
      setShareError("Set your web app URL above first.");
      return;
    }
    setShareBusy(true);
    setShareBusyAction("remove");
    setShareError(null);
    try {
      await deletePublicShare({
        baseUrl,
        id: existing.id,
        editToken: existing.editToken,
      });
      updatePublicShares((d) => setPublicShare(d, targetPath, null));
      showNoticeToast("Public link turned off.");
    } catch (err: unknown) {
      setShareError(errorText(err, "Couldn't turn off public link."));
    } finally {
      setShareBusy(false);
      setShareBusyAction(null);
    }
  }, [
    getEffectiveWebUrl,
    shareBusy,
    shareDialogPath,
    showNoticeToast,
    updatePublicShares,
  ]);

  const handleSidebarWidthChange = useCallback(
    (width: number | null) => {
      setSidebarWidthState(width ?? DEFAULT_SIDEBAR_WIDTH);
      updateDeviceState((s) => setSidebarWidth(s, width));
    },
    [updateDeviceState],
  );

  const handleRemoveRecent = useCallback(
    (path: string) => {
      updateDeviceState((s) => removeRecent(s, path));
      setPlacesTick((n) => n + 1);
    },
    [updateDeviceState],
  );

  const handleClearRecent = useCallback(() => {
    updateDeviceState((s) => clearRecent(s));
    setPlacesTick((n) => n + 1);
  }, [updateDeviceState]);

  markSavedPathRef.current = (relPath: string) => {
    const mode = accountRef.current?.mode;
    if (mode !== "github" && mode !== "google") return;
    pendingPathsRef.current.add(relPath);
    setPendingCount(pendingPathsRef.current.size);
    schedulerRef.current?.trigger("edit");
  };

  const getGoogleAccessToken = useCallback(async (email: string): Promise<string> => {
    const cached = googleTokenCacheRef.current;
    if (
      cached &&
      cached.email === email &&
      Date.now() < cached.expiresAt - 60_000
    ) {
      return cached.accessToken;
    }
    if (isWebRuntime()) {
      const raw = await loadToken(googleAccountKey(email));
      const parsed = parseWebGoogleToken(raw);
      if (parsed && !isGisTokenExpired(parsed.expiresAtMs)) {
        googleTokenCacheRef.current = {
          email,
          accessToken: parsed.accessToken,
          expiresAt: parsed.expiresAtMs,
        };
        return parsed.accessToken;
      }
      googleTokenCacheRef.current = null;
      throw new GoogleAuthError(
        "invalid-grant",
        "Google session expired. Sign in again to continue syncing.",
      );
    }
    const refreshToken = await loadToken(googleAccountKey(email));
    if (!refreshToken) {
      throw new GoogleAuthError(
        "invalid-grant",
        "No Google sign-in token saved. Sign in again to sync.",
      );
    }
    const envClientId =
      (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() ??
      "";
    const envClientSecret =
      (import.meta.env.VITE_GOOGLE_CLIENT_SECRET as string | undefined)?.trim() ??
      "";
    const clientId = googleOAuthConfigRef.current?.clientId || envClientId;
    const clientSecret =
      googleOAuthConfigRef.current?.clientSecret || envClientSecret || undefined;
    if (!clientId) {
      throw new GoogleAuthError(
        "invalid-client",
        "Google OAuth Client ID is not configured. Sign in again to continue.",
      );
    }
    const refreshed = await refreshAccessToken({
      clientId,
      clientSecret,
      refreshToken,
    });
    googleTokenCacheRef.current = {
      email,
      accessToken: refreshed.accessToken,
      expiresAt: Date.now() + Math.max(60, refreshed.expiresIn) * 1000,
    };
    return refreshed.accessToken;
  }, []);

  const recordSyncResult = useCallback(async (res: SyncResult, at: Date) => {
    const entry = logEntryFor(res, at);
    const nextLog = addLogEntry(syncLogRef.current, entry);
    setSyncLog(nextLog);
    try {
      await deviceFileSystem().writeText(
        SYNC_LOG_PATH,
        serializeSyncLog(nextLog),
      );
    } catch {
      // Non-fatal
    }
  }, []);

  const runAppSync = useCallback(async () => {
    const isManual = manualSyncPendingRef.current;
    const quietSuccess = quietSuccessPendingRef.current;
    const allowMassDelete = allowMassDeleteNextRef.current;
    manualSyncPendingRef.current = false;
    quietSuccessPendingRef.current = false;
    allowMassDeleteNextRef.current = false;

    if (syncingRef.current) return;

    const curAccount = accountRef.current;
    if (
      !curAccount ||
      (curAccount.mode !== "github" && curAccount.mode !== "google")
    ) {
      if (isManual) {
        showNoticeToast("Not connected to a cloud account");
      }
      return;
    }

    const deviceFs = deviceFileSystem();
    const curRoot = notesRootRef.current;

    const doRun = async () => {
      syncingRef.current = true;
      setSyncing(true);
      try {
        // Notes folder guard on desktop: pause if the user switched folders after a prior sync
        if (platform === "desktop" && curRoot !== null) {
          const curDisplay = displayRoot(curRoot);
          try {
            if ((await deviceFs.exists(SYNC_ROOT_PATH)) === "file") {
              const savedRoot = (await deviceFs.readText(SYNC_ROOT_PATH)).trim();
              if (
                savedRoot &&
                savedRoot.toLowerCase() !== curDisplay.toLowerCase()
              ) {
                const msg =
                  "The notes folder changed since the last sync. Sync is paused so nothing on GitHub gets deleted.";
                setFolderChangedPaused(true);
                setLastError({ message: msg, needsToken: false });
                if (schedulerRef.current) {
                  schedulerRef.current.paused = true;
                }
                if (isManual) {
                  showNoticeToast(msg, {
                    label: "Set up sync for this folder",
                    onAction: () => {
                      setToast(null);
                      void handleSetupSyncForFolderRef.current();
                    },
                  });
                }
                return;
              }
            }
          } catch {
            // Proceed if sync-root.txt is unreadable
          }
        }

        const flushed = await flushBeforeAction();
        if (!flushed) return;

        let res: SyncResult;
        if (curAccount.mode === "google") {
          let accessToken: string;
          try {
            accessToken = await getGoogleAccessToken(curAccount.email);
          } catch (err: unknown) {
            const isAuthErr =
              err instanceof GoogleAuthError &&
              (err.kind === "invalid-grant" || err.kind === "invalid-client");
            const isOfflineErr =
              err instanceof GoogleAuthError && err.kind === "offline";
            const msg =
              err instanceof GoogleAuthError
                ? err.message
                : "Couldn't refresh Google sign-in. Please try again.";
            if (isAuthErr) {
              if (schedulerRef.current) {
                schedulerRef.current.paused = true;
              }
              setLastError({ message: msg, needsToken: true });
              await recordSyncResult(
                { ok: false, error: "auth", message: msg },
                new Date(),
              );
              if (isManual) {
                showNoticeToast(msg, {
                  label: "Sign in again",
                  onAction: () => {
                    setToast(null);
                    setSetupStep("connect-google");
                  },
                });
              }
            } else if (isOfflineErr) {
              if (schedulerRef.current) {
                schedulerRef.current.online = false;
              }
              setOnline(false);
              await recordSyncResult(
                { ok: false, error: "offline", message: msg },
                new Date(),
              );
              if (isManual) {
                showNoticeToast("Offline");
              }
            } else {
              setLastError({ message: msg, needsToken: false });
              await recordSyncResult(
                { ok: false, error: "other", message: msg },
                new Date(),
              );
              if (isManual) {
                showNoticeToast(msg);
              }
            }
            return;
          }

          res = await runDriveSync({
            fs: fsRef.current!,
            store: driveSyncStoreRef.current!,
            client: new GoogleDriveClient(accessToken),
            rootFolderId: curAccount.rootFolderId,
            merge: mergeText,
            allowMassDelete,
          });
        } else {
          const key = accountKey(curAccount.owner, curAccount.repo);
          let token: string | null;
          try {
            token = await loadToken(key);
          } catch (err: unknown) {
            const msg = errorText(
              err,
              "Couldn't read the saved GitHub token. Please try syncing again.",
            );
            setLastError({ message: msg, needsToken: false });
            await recordSyncResult(
              { ok: false, error: "other", message: msg },
              new Date(),
            );
            if (isManual) {
              showNoticeToast(msg);
            }
            return;
          }
          if (!token) {
            const msg = "No GitHub token saved. Update it to sync.";
            if (schedulerRef.current) {
              schedulerRef.current.paused = true;
            }
            setLastError({ message: msg, needsToken: true });
            await recordSyncResult(
              { ok: false, error: "auth", message: msg },
              new Date(),
            );
            if (isManual) {
              showNoticeToast(msg, {
                label: "Update token",
                onAction: () => {
                  setToast(null);
                  setSetupStep("update-token");
                },
              });
            }
            return;
          }

          let activeAccount = curAccount;
          if (!activeAccount.deviceId) {
            activeAccount = { ...activeAccount, deviceId: newDeviceId() };
            try {
              skipNextStartupSyncRef.current = true;
              await saveAccountToDisk(activeAccount);
              accountRef.current = activeAccount;
            } catch {
              // Non-fatal
            }
          }

          let extraFileOnPush: { path: string; text: string } | undefined;
          if (activeAccount.deviceId) {
            const entryPath = deviceEntryPath(activeAccount.deviceId);
            let existingEntry: DeviceEntry | null = null;
            try {
              if ((await fsRef.current!.exists(entryPath)) === "file") {
                existingEntry = parseDeviceEntry(
                  await fsRef.current!.readText(entryPath),
                );
              }
            } catch {
              existingEntry = null;
            }

            const now = new Date();
            if (deviceEntryDue(existingEntry, now)) {
              extraFileOnPush = {
                path: entryPath,
                text: serializeDeviceEntry({
                  name: activeAccount.deviceName,
                  platform: devicePlatform,
                  lastSync: now.toISOString(),
                }),
              };
            }
          }

          const remote = new GitHubRemote({
            owner: activeAccount.owner,
            repo: activeAccount.repo,
            branch: activeAccount.branch,
            token,
          });

          res = await runSync({
            fs: fsRef.current!,
            store: syncStoreRef.current!,
            remote,
            branch: activeAccount.branch,
            merge: mergeText,
            allowMassDelete,
            extraFileOnPush,
          });
        }

        const finishedAt = new Date();
        await recordSyncResult(res, finishedAt);

        if (!res.ok) {
          if (schedulerRef.current && shouldPauseAutoSync(res)) {
            schedulerRef.current.paused = true;
          }
          if (res.error === "mass-delete") {
            setLastError({ message: res.message, needsToken: false });
            setConfirmError(null);
            setConfirmState({
              kind: "mass-delete",
              message: res.message,
              deletingPages: res.deletingPages ?? [],
              uploadingCount: res.uploadingCount ?? 0,
            });
          } else if (res.error === "auth") {
            setLastError({ message: res.message, needsToken: true });
            if (curAccount.mode === "google") {
              googleTokenCacheRef.current = null;
            }
            if (isManual) {
              showNoticeToast(res.message, {
                label:
                  curAccount.mode === "google"
                    ? "Sign in again"
                    : "Update token",
                onAction: () => {
                  setToast(null);
                  setSetupStep(
                    curAccount.mode === "google"
                      ? "connect-google"
                      : "update-token",
                  );
                },
              });
            }
          } else if (res.error === "offline") {
            if (schedulerRef.current) {
              schedulerRef.current.online = false;
            }
            setOnline(false);
            if (isManual) {
              const p = pendingPathsRef.current.size;
              showNoticeToast(
                p > 0
                  ? `Offline: ${p} ${p === 1 ? "change" : "changes"} will sync later`
                  : "Offline",
              );
            }
          } else {
            setLastError({ message: res.message, needsToken: false });
            if (isManual) {
              showNoticeToast(res.message);
            }
          }
          return;
        }

        // Sync succeeded
        setFolderChangedPaused(false);
        setLastError(null);
        if (schedulerRef.current) {
          schedulerRef.current.online = true;
          schedulerRef.current.paused = false;
        }
        setOnline(true);
        setLastSyncedAt(finishedAt.toISOString());

        // Record synced notes root on desktop after first successful sync
        if (platform === "desktop" && curRoot !== null) {
          try {
            if ((await deviceFs.exists(SYNC_ROOT_PATH)) !== "file") {
              await deviceFs.writeText(
                SYNC_ROOT_PATH,
                `${displayRoot(curRoot)}\n`,
              );
            }
          } catch {
            // Non-fatal
          }
        }

        // Reload tree, trash, settings, and currently open page if changed by sync
        const store = storeRef.current!;
        let syncedTree: TreeNode[] | null = null;
        try {
          await store.fixMissingPages();
          const nextTree = await store.listTree();
          syncedTree = nextTree;
          setTree(nextTree);
          setTreeError(null);
        } catch (err: unknown) {
          console.error("Failed to reload tree after sync:", err);
        }

        await refreshTrashList();
        await refreshDevicesFromDisk();
        try {
          await loadSettingsFromDisk();
          await loadFavoritesFromDisk();
          await loadPageIconsFromDisk();
          await loadPublicSharesFromDisk();
        } catch {
          // Non-fatal
        }

        if (
          isWebRuntime() &&
          syncedTree !== null &&
          pendingHashPathRef.current !== null &&
          findNodeByPath(syncedTree, pendingHashPathRef.current) !== null
        ) {
          const hashTarget = pendingHashPathRef.current;
          pendingHashPathRef.current = null;
          openPage(hashTarget, { recordLastPage: false });
        }

        const currentOpen = openPathRef.current;
        if (currentOpen !== null) {
          const openMd = `${currentOpen}.md`;
          if (res.deletedLocal.includes(openMd)) {
            readSeqRef.current++;
            setOpenPath(null);
            setPageContent(null);
            setPageInitialPlace(null);
            setPageError(null);
            updateDeviceState((s) => setDeviceLastPage(s, null));
          } else if (
            (res.downloaded.includes(openMd) || res.merged.includes(openMd)) &&
            !autosaverRef.current!.hasPending(currentOpen)
          ) {
            const seq = ++readSeqRef.current;
            try {
              const diskText = await store.read(currentOpen);
              if (
                readSeqRef.current === seq &&
                !autosaverRef.current!.hasPending(currentOpen)
              ) {
                const currentEditorText = editorRef.current?.getText();
                if (
                  currentEditorText !== null &&
                  currentEditorText !== undefined
                ) {
                  if (diskText !== currentEditorText) {
                    editorRef.current?.replaceExternalText(diskText);
                  }
                } else {
                  setPageContent(diskText);
                  setLoadVersion((v) => v + 1);
                }
              }
            } catch {
              // Non-fatal
            }
          }
        }

        const nextConflicts = updateConflicts(
          conflictsRef.current,
          res.conflicts,
          finishedAt,
        );
        setConflicts(nextConflicts);
        try {
          await deviceFs.writeText(
            CONFLICTS_PATH,
            serializeConflicts(nextConflicts),
          );
        } catch {
          // Non-fatal
        }

        await refreshPendingFromDisk();

        if (platform === "android" && pendingPathsRef.current.size === 0) {
          void cancelSyncReminder();
        }

        const attention = res.conflicts.length + res.skipped.length;
        if (isManual && !quietSuccess) {
          if (attention > 0) {
            const message =
              attention === 1
                ? "Synced, 1 page needs attention"
                : `Synced, ${attention} pages need attention`;
            if (nextConflicts.length > 0) {
              showNoticeToast(message, {
                label: "Show",
                onAction: () => {
                  setToast(null);
                  setConflictListOpen(true);
                },
              });
            } else {
              showNoticeToast(message);
            }
          } else {
            showNoticeToast("Synced");
          }
        }
      } finally {
        syncingRef.current = false;
        setSyncing(false);
        activeSyncPromiseRef.current = null;
      }
    };

    const p = doRun();
    activeSyncPromiseRef.current = p;
    await p;
  }, [
    devicePlatform,
    flushBeforeAction,
    getGoogleAccessToken,
    loadSettingsFromDisk,
    platform,
    recordSyncResult,
    refreshDevicesFromDisk,
    refreshPendingFromDisk,
    refreshTrashList,
    saveAccountToDisk,
    showNoticeToast,
    updateDeviceState,
  ]);

  runAppSyncRef.current = runAppSync;

  const finalizeAndSync = useCallback(
    async (
      candidate: Extract<Account, { mode: "github" }>,
      opts: { origin: SecondDeviceOrigin; banner: string | null },
    ) => {
      const deviceFs = deviceFileSystem();
      const deviceId =
        candidate.deviceId ?? accountRef.current?.deviceId ?? newDeviceId();
      const finalAccount: Extract<Account, { mode: "github" }> = {
        ...candidate,
        deviceId,
      };

      await syncStoreRef.current!.reset();
    await driveSyncStoreRef.current!.reset();
      try {
        if ((await deviceFs.exists(CONFLICTS_PATH)) === "file") {
          await deviceFs.remove(CONFLICTS_PATH);
        }
      } catch {
        // Non-fatal
      }
      setConflicts([]);
      setCompareOpen(false);
      setConflictListOpen(false);

      skipNextStartupSyncRef.current = true;
      await saveAccountToDisk(finalAccount);
      accountRef.current = finalAccount;

      await fsRef.current!.writeText(
        deviceEntryPath(deviceId),
        serializeDeviceEntry({
          name: finalAccount.deviceName,
          platform: devicePlatform,
          lastSync: new Date().toISOString(),
        }),
      );
      await refreshDevicesFromDisk();

      if (platform === "desktop" && notesRootRef.current !== null) {
        try {
          await deviceFs.writeText(
            SYNC_ROOT_PATH,
            `${displayRoot(notesRootRef.current)}\n`,
          );
        } catch {
          // Non-fatal
        }
      }

      setFolderChangedPaused(false);
      setLastError(null);
      setSecondDeviceFlow(null);
      setSecondDeviceError(null);
      setSecondDeviceBusy(false);
      setSetupStep("none");
      gitHubSetupActiveRef.current = false;

      if (schedulerRef.current) {
        schedulerRef.current.paused = false;
        const isOnline =
          typeof navigator === "undefined" ? true : navigator.onLine;
        schedulerRef.current.online = isOnline;
        setOnline(isOnline);
      }

      if (opts.banner) {
        showNoticeToast(opts.banner);
      }

      schedulerRef.current?.trigger("start");
    },
    [
      devicePlatform,
      platform,
      refreshDevicesFromDisk,
      saveAccountToDisk,
      showNoticeToast,
    ],
  );

  const beginGitHubSetup = useCallback(
    async (
      candidate: Extract<Account, { mode: "github" }>,
      opts: { origin: SecondDeviceOrigin; previousAccount: Account | null },
    ) => {
      gitHubSetupActiveRef.current = true;
      if (schedulerRef.current) {
        schedulerRef.current.paused = true;
        schedulerRef.current.cancelTimer();
      }
      if (activeSyncPromiseRef.current) {
        try {
          await activeSyncPromiseRef.current;
        } catch {
          // Proceed once in-flight sync finishes
        }
      }

      setSecondDeviceError(null);
      setSecondDeviceBusy(true);
      setSecondDeviceFlow({
        stage: "checking",
        origin: opts.origin,
        candidate,
        previousAccount: opts.previousAccount,
      });

      try {
        const flushed = await flushBeforeAction();
        if (!flushed) {
          throw new Error(SAVE_ERROR_MESSAGE);
        }

        const key = accountKey(candidate.owner, candidate.repo);
        const token = await loadToken(key);
        if (!token) {
          throw new Error("No GitHub token saved. Update it to sync.");
        }

        const remote = new GitHubRemote({
          owner: candidate.owner,
          repo: candidate.repo,
          branch: candidate.branch,
          token,
        });

        const head = await remote.getHead();
        const remoteFiles = head === null ? {} : await remote.getFiles(head.tree);
        const remotePaths = Object.keys(remoteFiles);
        const kind = classifyRepo(remotePaths);

        await storeRef.current!.fixMissingPages();
        const localMap = await scanLocal(fsRef.current!);
        const localPagePaths = Object.keys(localMap).filter(isPagePath);

        if (kind === "fresh") {
          await finalizeAndSync(candidate, {
            origin: opts.origin,
            banner: "Your notes are being uploaded",
          });
          return;
        }

        if (kind === "foreign") {
          setSecondDeviceFlow({
            stage: "foreign",
            origin: opts.origin,
            candidate,
            previousAccount: opts.previousAccount,
            remotePaths,
            localPagePaths,
          });
          setSecondDeviceBusy(false);
          return;
        }

        // kind === "existing"
        if (localPagePaths.length === 0) {
          await finalizeAndSync(candidate, {
            origin: opts.origin,
            banner: "Your notes are being downloaded",
          });
          return;
        }

        const localTop = await listSiblingNames(fsRef.current!, "");
        const remoteTop = topLevelNamesFromPaths(remotePaths);
        const existingTopNames = [...new Set([...localTop, ...remoteTop])];
        const importFolder = importFolderName(
          candidate.deviceName,
          existingTopNames,
        );

        setSecondDeviceFlow({
          stage: "choice",
          origin: opts.origin,
          candidate,
          previousAccount: opts.previousAccount,
          remotePaths,
          localPagePaths,
          importFolder,
        });
        setSecondDeviceBusy(false);
      } catch (err: unknown) {
        const msg = errorText(
          err,
          "Couldn't check the repository. Please try again.",
        );
        setSecondDeviceFlow(null);
        setSecondDeviceError(null);
        setSecondDeviceBusy(false);
        gitHubSetupActiveRef.current = false;

        if (opts.origin === "connect") {
          const prev = opts.previousAccount;
          const sameRepo =
            prev?.mode === "github" &&
            prev.owner === candidate.owner &&
            prev.repo === candidate.repo;
          if (!sameRepo) {
            void clearToken(accountKey(candidate.owner, candidate.repo)).catch(
              () => {},
            );
          }
          setSetupStep("connect-github");
          showNoticeToast(msg);
        } else {
          setLastError({ message: msg, needsToken: false });
          showNoticeToast(msg);
        }
      }
    },
    [finalizeAndSync, flushBeforeAction, showNoticeToast],
  );

  beginGitHubSetupRef.current = beginGitHubSetup;

  const handleUseForeignRepo = useCallback(async () => {
    const flow = secondDeviceFlowRef.current;
    if (!flow || flow.stage !== "foreign" || secondDeviceBusy) return;
    setSecondDeviceBusy(true);
    setSecondDeviceError(null);
    try {
      if (flow.localPagePaths.length === 0) {
        await finalizeAndSync(flow.candidate, {
          origin: flow.origin,
          banner: "Your notes are being downloaded",
        });
        return;
      }
      const localTop = await listSiblingNames(fsRef.current!, "");
      const remoteTop = topLevelNamesFromPaths(flow.remotePaths);
      const existingTopNames = [...new Set([...localTop, ...remoteTop])];
      const importFolder = importFolderName(
        flow.candidate.deviceName,
        existingTopNames,
      );
      setSecondDeviceFlow({
        stage: "choice",
        origin: flow.origin,
        candidate: flow.candidate,
        previousAccount: flow.previousAccount,
        remotePaths: flow.remotePaths,
        localPagePaths: flow.localPagePaths,
        importFolder,
      });
      setSecondDeviceBusy(false);
    } catch (err: unknown) {
      setSecondDeviceError(errorText(err, "Couldn't continue setup."));
      setSecondDeviceBusy(false);
    }
  }, [finalizeAndSync, secondDeviceBusy]);

  const handleChooseAnotherRepo = useCallback(async () => {
    const flow = secondDeviceFlowRef.current;
    if (!flow || flow.stage !== "foreign" || secondDeviceBusy) return;
    if (flow.origin === "connect") {
      const prev = flow.previousAccount;
      const sameRepo =
        prev?.mode === "github" &&
        prev.owner === flow.candidate.owner &&
        prev.repo === flow.candidate.repo;
      if (!sameRepo) {
        try {
          await clearToken(
            accountKey(flow.candidate.owner, flow.candidate.repo),
          );
        } catch {
          // Non-fatal
        }
      }
    }
    setSecondDeviceFlow(null);
    setSecondDeviceError(null);
    setSecondDeviceBusy(false);
    gitHubSetupActiveRef.current = false;
    setSetupStep("connect-github");
  }, [secondDeviceBusy]);

  const handleSecondDeviceChoice = useCallback(
    async (choice: SecondDeviceChoice) => {
      const flow = secondDeviceFlowRef.current;
      if (!flow || flow.stage !== "choice" || secondDeviceBusy) return;
      setSecondDeviceBusy(true);
      setSecondDeviceError(null);
      try {
        const flushed = await flushBeforeAction();
        if (!flushed) {
          throw new Error(SAVE_ERROR_MESSAGE);
        }

        if (choice === "merge") {
          await finalizeAndSync(flow.candidate, {
            origin: flow.origin,
            banner: null,
          });
          return;
        }

        const store = storeRef.current!;

        if (choice === "import") {
          const plan = planImport(flow.localPagePaths, flow.importFolder);
          await store.createPage("", flow.importFolder);
          const movedTops = new Set<string>();
          for (const item of plan) {
            const topName = item.from.slice(0, -3).split("/")[0];
            if (movedTops.has(topName)) continue;
            movedTops.add(topName);
            const newPath = await store.move(topName, flow.importFolder);
            setExpanded((prev) => remapPaths(prev, topName, newPath));
            setSelectedPath((prev) =>
              prev === null ? null : remapPath(prev, topName, newPath),
            );
            setOpenPath((prev) =>
              prev === null ? null : remapPath(prev, topName, newPath),
            );
            navHistoryRef.current.remap(topName, newPath);
            updateDeviceState((s) => remapInside(s, topName, newPath));
            updateFoldState((s) => remapFolds(s, topName, newPath));
            updatePeekState((s) => remapFolds(s, topName, newPath));
          }
          syncNavFlags();
          const nextTree = await store.listTree();
          setTree(nextTree);
          setTreeError(null);
          await finalizeAndSync(flow.candidate, {
            origin: flow.origin,
            banner: null,
          });
          return;
        }

        // choice === "discard"
        await discardLocalPages(
          fsRef.current!,
          deviceFileSystem(),
          flow.localPagePaths,
          new Date(),
        );
        readSeqRef.current++;
        navHistoryRef.current = new NavHistory();
        syncNavFlags();
        setOpenPath(null);
        setSelectedPath(null);
        setPageContent(null);
        setPageInitialPlace(null);
        setPageError(null);
        setExpanded(new Set());
        updateDeviceState((s) => setDeviceLastPage(s, null));
        const nextTree = await store.listTree();
        setTree(nextTree);
        setTreeError(null);

        await finalizeAndSync(flow.candidate, {
          origin: flow.origin,
          banner: "Your notes are being downloaded",
        });
      } catch (err: unknown) {
        setSecondDeviceError(
          errorText(err, "Couldn't finish setting up sync. Please try again."),
        );
        setSecondDeviceBusy(false);
      }
    },
    [
      finalizeAndSync,
      flushBeforeAction,
      secondDeviceBusy,
      syncNavFlags,
      updateDeviceState,
      updateFoldState,
      updatePeekState,
    ],
  );

  const clearLocalSyncData = useCallback(async () => {
    if (schedulerRef.current) {
      schedulerRef.current.paused = true;
      schedulerRef.current.cancelTimer();
    }
    if (activeSyncPromiseRef.current) {
      try {
        await activeSyncPromiseRef.current;
      } catch {
        // Proceed once in-flight sync finishes
      }
    }
    await syncStoreRef.current!.reset();
    await driveSyncStoreRef.current!.reset();
    try {
      const deviceFs = deviceFileSystem();
      if ((await deviceFs.exists(CONFLICTS_PATH)) === "file") {
        await deviceFs.remove(CONFLICTS_PATH);
      }
    } catch {
      // Non-fatal
    }
    setConflicts([]);
    setCompareOpen(false);
    setConflictListOpen(false);
    setLastError(null);
    setFolderChangedPaused(false);
  }, []);

  const handleSetupSyncForFolder = useCallback(async () => {
    const curAccount = accountRef.current;
    if (!curAccount || curAccount.mode !== "github") return;
    await clearLocalSyncData();
    await beginGitHubSetup(curAccount, {
      origin: "folder-changed",
      previousAccount: curAccount,
    });
  }, [beginGitHubSetup, clearLocalSyncData]);

  handleSetupSyncForFolderRef.current = handleSetupSyncForFolder;

  const triggerSync = useCallback(
    (
      trigger: Trigger,
      opts?: { allowMassDelete?: boolean; quietSuccess?: boolean },
    ) => {
      if (trigger === "manual") {
        const mode = accountRef.current?.mode;
        if (mode !== "github" && mode !== "google") {
          showNoticeToast("Not connected to a cloud account");
          return;
        }
        if (opts?.quietSuccess) {
          quietSuccessPendingRef.current = true;
        } else {
          manualSyncPendingRef.current = true;
        }
      }
      if (opts?.allowMassDelete) {
        allowMassDeleteNextRef.current = true;
      }
      schedulerRef.current?.trigger(trigger);
    },
    [showNoticeToast],
  );

  const applyConflictResolution = useCallback(
    async (conflict: StoredConflict, choice: ConflictChoice) => {
      const curAccount = accountRef.current;
      if (conflictBusy) return;
      setConflictBusy(true);
      try {
        const flushed = await flushBeforeAction();
        if (!flushed) return;

        const fs = fsRef.current!;
        const store = storeRef.current!;
        const conflictPagePath = isPagePath(conflict.path)
          ? conflict.path.slice(0, -3)
          : null;

        const { parent } = splitPath(conflict.path);
        const [dirEntries, siblingNames] = await Promise.all([
          fs.list(parent),
          listSiblingNames(fs, parent),
        ]);
        const existingSet = new Set<string>();
        for (const entry of dirEntries) {
          existingSet.add(joinPath(parent, entry.name));
        }
        for (const name of siblingNames) {
          existingSet.add(`${joinPath(parent, name)}.md`);
        }

        const resolution = resolveConflict(
          conflict,
          choice,
          new Date(),
          [...existingSet],
        );

        let copyTitle: string | null = null;
        for (const write of resolution.writes) {
          if (isPagePath(write.path)) {
            const targetPagePath = write.path.slice(0, -3);
            if (choice === "both") {
              const { parent: copyParent, name: copyName } =
                splitPath(targetPagePath);
              const createdPath = await store.createPage(copyParent, copyName);
              await store.write(createdPath, write.text);
              copyTitle = pageTitleFromPath(createdPath);
            } else {
              await store.write(targetPagePath, write.text);
            }
          } else {
            await fs.writeText(write.path, write.text);
          }
        }

        if (
          choice === "theirs" &&
          conflictPagePath !== null &&
          openPathRef.current === conflictPagePath
        ) {
          const nextText = conflict.remoteText;
          const currentEditorText = editorRef.current?.getText();
          if (currentEditorText !== null && currentEditorText !== undefined) {
            if (nextText !== currentEditorText) {
              editorRef.current?.replaceExternalText(nextText);
            }
          } else {
            setPageContent(nextText);
            setLoadVersion((v) => v + 1);
          }
        }

        if (choice === "both") {
          const nextTree = await store.listTree();
          setTree(nextTree);
          setTreeError(null);
          if (conflictPagePath !== null) {
            setExpanded((prev) => expandTo(conflictPagePath, prev));
          }
        }

        const branch =
          curAccount?.mode === "github" ? curAccount.branch : "main";
        await syncStoreRef.current!.setBase(
          branch,
          resolution.base.path,
          resolution.base.sha,
          resolution.base.text,
        );

        const nextConflicts = conflictsRef.current.filter(
          (c) => c.path !== conflict.path,
        );
        setConflicts(nextConflicts);
        setCompareOpen(false);
        await deviceFileSystem().writeText(
          CONFLICTS_PATH,
          serializeConflicts(nextConflicts),
        );

        if (choice === "mine") {
          showNoticeToast("Kept your version.");
        } else if (choice === "theirs") {
          showNoticeToast("Replaced with the other version.");
        } else {
          showNoticeToast(
            copyTitle
              ? `Kept both — saved copy as "${copyTitle}".`
              : "Kept both versions.",
          );
        }

        if (curAccount?.mode === "github") {
          await refreshPendingFromDisk();
          triggerSync("manual", { quietSuccess: true });
        }
      } catch (err: unknown) {
        showNoticeToast(
          errorText(err, "Couldn't apply conflict choice. Please try again."),
        );
      } finally {
        setConflictBusy(false);
      }
    },
    [
      conflictBusy,
      flushBeforeAction,
      refreshPendingFromDisk,
      showNoticeToast,
      triggerSync,
    ],
  );

  const handleToggleCompare = useCallback(() => {
    setCompareOpen((prev) => {
      if (!prev) {
        const liveText = editorRef.current?.getText() ?? pageContent ?? "";
        setCompareLocalText(liveText);
        return true;
      }
      return false;
    });
  }, [pageContent]);

  const handleOpenConflictFromList = useCallback(
    (conflict: StoredConflict) => {
      setConflictListOpen(false);
      if (isPagePath(conflict.path)) {
        openPage(conflict.path.slice(0, -3));
      }
    },
    [openPage],
  );

  const openFindBar = useCallback(
    (opts: { showReplace: boolean; forceFocusFind?: boolean }) => {
      if (openPathRef.current === null || trashOpenRef.current) return;
      setMenuState(null);
      setPageMatches(null);

      const sel = editorRef.current?.getSelection();
      let nextQuery = findQueryRef.current;
      if (
        sel &&
        sel.from !== sel.to &&
        !sel.text.includes("\n") &&
        !sel.text.includes("\r") &&
        sel.text.trim().length > 0
      ) {
        nextQuery = sel.text;
        setFindQuery(nextQuery);
      }

      if (!findOpenRef.current) {
        findAnchorPosRef.current = sel ? sel.from : 0;
      }

      const target: "find" | "replace" =
        opts.showReplace && !opts.forceFocusFind && nextQuery.trim().length > 0
          ? "replace"
          : "find";

      findSearchSeqRef.current++;
      setFindShowReplace(opts.showReplace);
      setFindFocusTarget(target);
      setFindOpen(true);
      setFindFocusTrigger((n) => n + 1);
    },
    [],
  );

  const closeFindBar = useCallback(() => {
    if (!findOpenRef.current) return;
    setFindOpen(false);
    setFindMatchesList([]);
    setFindActiveIndex(-1);
    editorRef.current?.focus();
  }, []);

  const handleFindQueryChange = useCallback((next: string) => {
    findSearchSeqRef.current++;
    setFindQuery(next);
  }, []);

  const handleToggleMatchCase = useCallback(() => {
    findSearchSeqRef.current++;
    setFindOptions((prev) => ({ ...prev, matchCase: !prev.matchCase }));
  }, []);

  const handleToggleWholeWord = useCallback(() => {
    findSearchSeqRef.current++;
    setFindOptions((prev) => ({ ...prev, wholeWord: !prev.wholeWord }));
  }, []);

  const handleFindStep = useCallback((dir: 1 | -1) => {
    const matches = findMatchesRef.current;
    if (matches.length === 0) return;
    const nextIdx = stepIndex(matches.length, findActiveIndexRef.current, dir);
    if (nextIdx < 0) return;
    findAnchorPosRef.current = matches[nextIdx].from;
    setFindActiveIndex(nextIdx);
    setFindJumpSeq(++matchJumpSeqRef.current);
  }, []);

  const handleFindReplace = useCallback(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const doc = editor.getText();
    if (doc === null) return;
    const matches = findMatchesRef.current;
    const activeIdx = findActiveIndexRef.current;
    if (matches.length === 0 || activeIdx < 0 || activeIdx >= matches.length) {
      return;
    }

    const cur = matches[activeIdx];
    const sel = editor.getSelection();
    if (!sel || sel.from !== cur.from || sel.to !== cur.to) {
      setFindJumpSeq(++matchJumpSeqRef.current);
      return;
    }

    const replacement = findReplacementRef.current;
    const { doc: nextDoc, next } = replaceOne(doc, cur, replacement);
    skipNextFindEffectRef.current = true;
    editor.replaceRange(cur.from, cur.to, replacement);

    const nextMatches = filterVisibleMatches(
      nextDoc,
      findInText(nextDoc, findQueryRef.current, findOptionsRef.current),
    );
    const nextIdx = matchIndexFrom(nextMatches, next);
    findAnchorPosRef.current =
      nextIdx >= 0 ? nextMatches[nextIdx].from : next;
    setFindMatchesList(nextMatches);
    setFindActiveIndex(nextIdx);
    if (nextIdx >= 0) {
      setFindJumpSeq(++matchJumpSeqRef.current);
    }
  }, []);

  const handleFindReplaceAll = useCallback(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const doc = editor.getText();
    if (doc === null) return;
    const matches = filterVisibleMatches(
      doc,
      findInText(doc, findQueryRef.current, findOptionsRef.current),
    );
    if (matches.length === 0) return;

    const replacement = findReplacementRef.current;
    skipNextFindEffectRef.current = true;
    editor.replaceRanges(matches, replacement);

    const afterDoc = editor.getText() ?? "";
    const remaining = filterVisibleMatches(
      afterDoc,
      findInText(afterDoc, findQueryRef.current, findOptionsRef.current),
    );
    const nextIdx = remaining.length > 0 ? 0 : -1;
    setFindMatchesList(remaining);
    setFindActiveIndex(nextIdx);
    showNoticeToast(`Replaced ${matches.length}`);
  }, [showNoticeToast]);

  // Recompute in-page find matches (debounced by 100 ms on pages > 2,000 lines)
  useEffect(() => {
    if (!findOpen || openPath === null) {
      setFindMatchesList([]);
      setFindActiveIndex(-1);
      return;
    }
    if (skipNextFindEffectRef.current) {
      skipNextFindEffectRef.current = false;
      lastComputedSearchSeqRef.current = findSearchSeqRef.current;
      return;
    }

    const lineCount = editorRef.current?.getLineCount() ?? 0;
    const delay = lineCount > 2000 ? 100 : 0;

    const run = () => {
      const doc = editorRef.current?.getText();
      if (doc === null || doc === undefined) return;
      const matches = filterVisibleMatches(
        doc,
        findInText(doc, findQuery, findOptions),
      );
      const isSearchTrigger =
        findSearchSeqRef.current !== lastComputedSearchSeqRef.current;
      lastComputedSearchSeqRef.current = findSearchSeqRef.current;

      const nextIdx = matchIndexFrom(matches, findAnchorPosRef.current);
      setFindMatchesList(matches);
      setFindActiveIndex(nextIdx);
      if (isSearchTrigger && nextIdx >= 0) {
        setFindJumpSeq(++matchJumpSeqRef.current);
      }
    };

    if (delay === 0) {
      run();
      return;
    }
    const timer = setTimeout(run, delay);
    return () => clearTimeout(timer);
  }, [findOpen, findQuery, findOptions, openPath, loadVersion, findDocVersion]);

  // Close the find bar when switching pages or opening trash (options stay persisted)
  useEffect(() => {
    if (findOpenRef.current) {
      setFindOpen(false);
      setFindMatchesList([]);
      setFindActiveIndex(-1);
    }
  }, [openPath, trashOpen]);

  // Debounced search recomputation (at most every 150ms) as user types
  useEffect(() => {
    if (!searchOpen) return;
    const timer = setTimeout(() => {
      const corpus = searchCorpusRef.current;
      if (!corpus) return;
      setSearchResults(
        searchPages(corpus, searchQuery).slice(0, MAX_SEARCH_PAGES),
      );
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchOpen, searchQuery]);

  const openSwitcher = useCallback(() => {
    setMenuState(null);
    setNameEdit(null);
    setNameError(null);
    if (narrowRef.current && !switcherOpenRef.current) {
      window.history.pushState({ switcherOpen: true }, "");
    }
    setSwitcherOpen(true);
  }, []);

  const closeSwitcher = useCallback(() => {
    if (!switcherOpenRef.current) return;
    if (narrowRef.current && window.history.state?.switcherOpen) {
      window.history.back();
    } else {
      setSwitcherOpen(false);
    }
  }, []);

  const handleSwitcherSelect = useCallback(
    (path: string) => {
      const fromNarrowSwitcher =
        narrowRef.current && !!window.history.state?.switcherOpen;
      setSwitcherOpen(false);
      openPage(path, { replaceHistory: fromNarrowSwitcher });
    },
    [openPage],
  );

  const openTrash = useCallback(() => {
    captureCurrentPlace();
    setMenuState(null);
    setNameEdit(null);
    setNameError(null);
    setTrashError(null);

    const wasOnTree = openPathRef.current === null && !trashOpenRef.current;

    (async () => {
      await autosaverRef.current!.flush();
      if (narrowRef.current && wasOnTree) {
        window.history.pushState({ pageOpen: true, trash: true }, "");
      }
      setTrashOpen(true);

      try {
        await trashRef.current!.purgeExpired();
      } catch {
        // Carry on silently if purge fails
      }

      try {
        const items = await trashRef.current!.list();
        setTrashItems(items);
        setTrashError(null);
      } catch (err: unknown) {
        setTrashError(pageErrorMessage(err));
      }
    })();
  }, [captureCurrentPlace]);

  const startCreate = useCallback((parent: string) => {
    setMenuState(null);
    setNameError(null);
    if (parent !== "") {
      setExpanded((prev) => {
        const next = expandTo(parent, prev);
        next.add(parent);
        return next;
      });
    }
    setNameEdit({ mode: "create", parent });
  }, []);

  const startRename = useCallback((path: string) => {
    setMenuState(null);
    setNameError(null);
    setExpanded((prev) => expandTo(path, prev));
    setNameEdit({
      mode: "rename",
      path,
      currentName: pageTitleFromPath(path),
    });
  }, []);

  const duplicatingRef = useRef(false);

  const refreshOpenPageFromDisk = useCallback(async (targetPath: string | null) => {
    if (targetPath === null || trashOpenRef.current) return;
    const seq = ++readSeqRef.current;
    try {
      const diskText = await storeRef.current!.read(targetPath);
      if (readSeqRef.current !== seq) return;
      const currentEditorText = editorRef.current?.getText();
      if (currentEditorText !== null && currentEditorText !== undefined) {
        if (diskText !== currentEditorText) {
          editorRef.current?.replaceExternalText(diskText);
          setPageContent(diskText);
        }
      } else {
        setPageContent(diskText);
        setLoadVersion((v) => v + 1);
      }
    } catch {
      // Non-fatal
    }
  }, []);

  const runDuplicate = useCallback(
    async (path: string, includeSubPages: boolean, fromDialog: boolean) => {
      if (duplicatingRef.current) return;
      duplicatingRef.current = true;
      if (fromDialog) {
        setDuplicateBusy(true);
        setDuplicateError(null);
      }
      try {
        const flushed = await flushBeforeAction();
        if (!flushed) {
          if (fromDialog) {
            setDuplicateDialog(null);
            setDuplicateError(null);
          }
          return;
        }
        const store = storeRef.current!;
        const newPath = await store.duplicate(path, { includeSubPages });
        const nextTree = await store.listTree();
        setTree(nextTree);
        setTreeError(null);
        updatePageIcons(
          (d) => copyPageIconsInside(d, path, newPath, includeSubPages),
          { notifySync: false },
        );
        const { parent } = splitPath(newPath);
        setExpanded((prev) => {
          const next = expandTo(newPath, prev);
          if (parent !== "") {
            next.add(parent);
          }
          return next;
        });
        setDuplicateDialog(null);
        setDuplicateError(null);
        openPage(newPath);
        warnIfLongPath(nextTree, newPath);
        notifyStructuralChange();
      } catch (err: unknown) {
        if (err instanceof PageError && err.code === "not-found") {
          try {
            const nextTree = await storeRef.current!.listTree();
            setTree(nextTree);
          } catch {
            // Keep surfacing the original error below
          }
        }
        const msg = pageErrorMessage(err);
        if (fromDialog) {
          setDuplicateError(msg);
        } else {
          setTreeError(msg);
        }
      } finally {
        duplicatingRef.current = false;
        if (fromDialog) {
          setDuplicateBusy(false);
        }
      }
    },
    [flushBeforeAction, notifyStructuralChange, openPage, warnIfLongPath],
  );

  const startDuplicate = useCallback(
    (path: string) => {
      setMenuState(null);
      setNameEdit(null);
      setNameError(null);
      const subCount = countSubPages(treeRef.current, path);
      if (subCount > 0) {
        setDuplicateError(null);
        setDuplicateDialog({ path, subCount });
      } else {
        void runDuplicate(path, true, false);
      }
    },
    [runDuplicate],
  );

  const handleCopyPath = useCallback(
    async (displayPath: string) => {
      try {
        await copyText(displayPath);
        showNoticeToast("Copied path.");
      } catch (err: unknown) {
        console.error("Failed to copy path:", err);
        showNoticeToast("Couldn't copy to the clipboard.");
      }
    },
    [showNoticeToast],
  );

  const handleCopyLink = useCallback(
    async (path: string) => {
      setMenuState(null);
      setNameEdit(null);
      setNameError(null);
      try {
        await copyText(formatPageLink(path));
        showNoticeToast("Copied link.");
      } catch (err: unknown) {
        console.error("Failed to copy link:", err);
        showNoticeToast("Couldn't copy to the clipboard.");
      }
    },
    [showNoticeToast],
  );

  const handleCopyWebLink = useCallback(
    async (path: string) => {
      setMenuState(null);
      setNameEdit(null);
      setNameError(null);
      const base = getEffectiveWebUrl();
      if (!base) {
        showNoticeToast("Set your web app URL in Share first.");
        return;
      }
      try {
        const url = buildPersonalPageUrl(base, path);
        await copyText(url);
        showNoticeToast("Web link copied.");
      } catch (err: unknown) {
        console.error("Failed to copy web link:", err);
        showNoticeToast("Couldn't copy to the clipboard.");
      }
    },
    [getEffectiveWebUrl, showNoticeToast],
  );

  const handleOpenPageLink = useCallback(
    async (target: string) => {
      const existing = resolvePageTarget(treeRef.current, target);
      if (existing !== null) {
        openPage(existing);
        return;
      }

      const flushed = await flushBeforeAction();
      if (!flushed) {
        return;
      }

      const store = storeRef.current!;
      const norm = target.normalize("NFC").trim();
      const segments = norm.split("/").map((seg) => seg.trim());
      if (segments.length === 0 || segments.some((seg) => seg.length === 0)) {
        return;
      }

      let createdAny = false;
      try {
        const freshTree = await store.listTree();
        let level = freshTree;
        let parent = "";
        let finalPath = "";

        for (const seg of segments) {
          const segLower = seg.toLowerCase();
          const match =
            level.find(
              (node) => node.name.normalize("NFC").toLowerCase() === segLower,
            ) ?? null;
          if (match) {
            parent = match.path;
            finalPath = match.path;
            level = match.children;
          } else {
            const created = await store.createPage(parent, seg);
            createdAny = true;
            parent = created;
            finalPath = created;
            level = [];
          }
        }

        const nextTree = await store.listTree();
        setTree(nextTree);
        setTreeError(null);
        if (finalPath) {
          setExpanded((prev) => expandTo(finalPath, prev));
          openPage(finalPath);
          warnIfLongPath(nextTree, finalPath);
        }
        if (createdAny) {
          notifyStructuralChange();
        }
      } catch (err: unknown) {
        if (createdAny) {
          try {
            const nextTree = await store.listTree();
            setTree(nextTree);
            notifyStructuralChange();
          } catch {
            // Keep surfacing the original creation error below
          }
        }
        showNoticeToast(pageErrorMessage(err));
      }
    },
    [
      flushBeforeAction,
      notifyStructuralChange,
      openPage,
      showNoticeToast,
      warnIfLongPath,
    ],
  );

  const handleCopyFormatted = useCallback(
    async (path: string) => {
      setMenuState(null);
      setNameEdit(null);
      setNameError(null);
      const flushed = await flushBeforeAction();
      if (!flushed) {
        return;
      }
      let markdown: string;
      try {
        markdown = await storeRef.current!.read(path);
      } catch (err: unknown) {
        setTreeError(pageErrorMessage(err));
        return;
      }
      const { html, text } = markdownToFormatted(markdown);
      try {
        await copyFormatted(html, text);
        showNoticeToast("Copied as formatted text.");
      } catch (err: unknown) {
        console.error("Failed to copy formatted text:", err);
        showNoticeToast("Couldn't copy to the clipboard.");
      }
    },
    [flushBeforeAction, showNoticeToast],
  );

  const startMove = useCallback((path: string) => {
    setMenuState(null);
    setNameEdit(null);
    setNameError(null);
    setMoveError(null);
    setMovePath(path);
  }, []);

  const movePageToParent = useCallback(
    async (moving: string, newParent: string): Promise<boolean> => {
      const flushed = await flushBeforeAction();
      if (!flushed) {
        return false;
      }

      const store = storeRef.current!;
      captureCurrentPlace();
      const newPath = await store.move(moving, newParent);
      const nextTree = await store.listTree();
      setTree(nextTree);
      setTreeError(null);
      setExpanded((prev) =>
        expandTo(newPath, remapPaths(prev, moving, newPath)),
      );
      setSelectedPath((prev) =>
        prev === null ? null : remapPath(prev, moving, newPath),
      );
      const nextOpenPath =
        openPathRef.current === null
          ? null
          : remapPath(openPathRef.current, moving, newPath);
      setOpenPath(nextOpenPath);
      navHistoryRef.current.remap(moving, newPath);
      syncNavFlags();
      updateDeviceState((s) => remapInside(s, moving, newPath));
      updateFavorites((d) => remapFavoritesInside(d, moving, newPath), {
        notifySync: false,
      });
      updatePageIcons((d) => remapPageIconsInside(d, moving, newPath), {
        notifySync: false,
      });
      updatePublicShares((d) => remapPublicSharesInside(d, moving, newPath), {
        notifySync: false,
      });
      updateFoldState((s) => remapFolds(s, moving, newPath));
      updatePeekState((s) => remapFolds(s, moving, newPath));
      await refreshOpenPageFromDisk(nextOpenPath);
      warnIfLongPath(nextTree, newPath);
      notifyStructuralChange();
      return true;
    },
    [
      captureCurrentPlace,
      flushBeforeAction,
      notifyStructuralChange,
      refreshOpenPageFromDisk,
      syncNavFlags,
      updateDeviceState,
      updateFavorites,
      updatePageIcons,
      updateFoldState,
      updatePeekState,
      warnIfLongPath,
    ],
  );

  const handleMove = useCallback(
    async (newParent: string) => {
      const moving = movePathRef.current;
      if (moving === null || moveBusyRef.current) return;

      moveBusyRef.current = true;
      setMoveBusy(true);
      try {
        await movePageToParent(moving, newParent);
        setMovePath(null);
        setMoveError(null);
      } catch (err: unknown) {
        setMoveError(pageErrorMessage(err));
      } finally {
        moveBusyRef.current = false;
        setMoveBusy(false);
      }
    },
    [movePageToParent],
  );

  const handleDropMove = useCallback(
    async (moving: string, newParent: string) => {
      if (moveBusyRef.current || !canDropPage(moving, newParent)) return;

      moveBusyRef.current = true;
      setMoveBusy(true);
      try {
        await movePageToParent(moving, newParent);
      } catch (err: unknown) {
        showNoticeToast(pageErrorMessage(err));
      } finally {
        moveBusyRef.current = false;
        setMoveBusy(false);
      }
    },
    [movePageToParent, showNoticeToast],
  );

  const handleCancelMove = useCallback(() => {
    setMovePath(null);
    setMoveError(null);
  }, []);

  const movePathToTrash = useCallback(
    async (path: string): Promise<boolean> => {
      const flushed = await flushBeforeAction();
      if (!flushed) {
        return false;
      }

      const item = await trashRef.current!.moveToTrash(path);
      const [nextTree, nextTrash] = await Promise.all([
        storeRef.current!.listTree(),
        trashRef.current!.list(),
      ]);

      setTree(nextTree);
      setTreeError(null);
      setTrashItems(nextTrash);
      setExpanded((prev) => dropInside(prev, path));
      setSelectedPath((prev) =>
        prev !== null && isSameOrInside(prev, path) ? null : prev,
      );
      navHistoryRef.current.forget(path);
      syncNavFlags();
      updateDeviceState((s) => forgetInside(s, path));
      updateFavorites((d) => forgetFavoritesInside(d, path), {
        notifySync: false,
      });
      updatePageIcons((d) => forgetPageIconsInside(d, path), {
        notifySync: false,
      });
      updatePublicShares((d) => forgetPublicSharesInside(d, path), {
        notifySync: false,
      });
      updateFoldState((s) => forgetFolds(s, path));
      updatePeekState((s) => forgetFolds(s, path));

      if (
        openPathRef.current !== null &&
        isSameOrInside(openPathRef.current, path)
      ) {
        readSeqRef.current++;
        setOpenPath(null);
        setPageContent(null);
        setPageInitialPlace(null);
        setPageError(null);
        if (narrowRef.current && window.history.state?.pageOpen) {
          window.history.back();
        }
      }

      setToast({
        key: ++toastSeqRef.current,
        message: `Moved "${item.title}" to the trash.`,
        itemId: item.id,
      });

      notifyStructuralChange();
      return true;
    },
    [
      flushBeforeAction,
      notifyStructuralChange,
      refreshOpenPageFromDisk,
      syncNavFlags,
      updateDeviceState,
      updateFoldState,
      updatePeekState,
    ],
  );

  const startDelete = useCallback(
    (path: string) => {
      setMenuState(null);
      setNameEdit(null);
      setNameError(null);
      setConfirmError(null);

      const subPageCount = countSubPages(treeRef.current, path);
      if (subPageCount === 0) {
        void movePathToTrash(path).catch((err: unknown) => {
          setTreeError(pageErrorMessage(err));
          if (err instanceof PageError && err.code === "not-found") {
            void storeRef.current!.listTree().then(setTree).catch(() => {});
          }
        });
        return;
      }

      setConfirmState({
        kind: "trash",
        path,
        name: pageTitleFromPath(path),
        subPageCount,
      });
    },
    [movePathToTrash],
  );

  const handleRestore = useCallback(
    async (itemId: string) => {
      setToast((prev) => (prev && prev.itemId === itemId ? null : prev));
      setTrashBusy(true);
      setTrashError(null);
      try {
        const flushed = await flushBeforeAction();
        if (!flushed) return;

        const restoredPath = await trashRef.current!.restore(itemId);
        const [nextTree, nextTrash] = await Promise.all([
          storeRef.current!.listTree(),
          trashRef.current!.list(),
        ]);

        setTree(nextTree);
        setTreeError(null);
        setTrashItems(nextTrash);
        setExpanded((prev) => expandTo(restoredPath, prev));
        openPage(restoredPath);
        notifyStructuralChange();
      } catch (err: unknown) {
        const msg = pageErrorMessage(err);
        if (trashOpenRef.current) {
          setTrashError(msg);
        } else {
          setTreeError(msg);
        }
        await refreshTrashList();
      } finally {
        setTrashBusy(false);
      }
    },
    [flushBeforeAction, notifyStructuralChange, openPage, refreshTrashList],
  );

  const handleSubmitNameEdit = useCallback(
    async (rawValue: string) => {
      const edit = nameEditRef.current;
      if (!edit) return;

      setNameBusy(true);
      try {
        const flushed = await flushBeforeAction();
        if (!flushed) {
          setNameEdit(null);
          setNameError(null);
          return;
        }

        const store = storeRef.current!;
        if (edit.mode === "create") {
          const newPath = await store.createPage(edit.parent, rawValue);
          const nextTree = await store.listTree();
          setTree(nextTree);
          setTreeError(null);
          setExpanded((prev) => {
            const next = expandTo(newPath, prev);
            if (edit.parent !== "") {
              next.add(edit.parent);
            }
            return next;
          });
          setNameEdit(null);
          setNameError(null);
          openPage(newPath);
          warnIfLongPath(nextTree, newPath);
          notifyStructuralChange();
        } else {
          captureCurrentPlace();
          const newPath = await store.rename(edit.path, rawValue);
          const nextTree = await store.listTree();
          setTree(nextTree);
          setTreeError(null);
          setExpanded((prev) => remapPaths(prev, edit.path, newPath));
          setSelectedPath((prev) =>
            prev === null ? null : remapPath(prev, edit.path, newPath),
          );
          const nextOpenPath =
            openPathRef.current === null
              ? null
              : remapPath(openPathRef.current, edit.path, newPath);
          setOpenPath(nextOpenPath);
          navHistoryRef.current.remap(edit.path, newPath);
          syncNavFlags();
          updateDeviceState((s) => remapInside(s, edit.path, newPath));
          updateFavorites((d) => remapFavoritesInside(d, edit.path, newPath), {
            notifySync: false,
          });
          updatePageIcons((d) => remapPageIconsInside(d, edit.path, newPath), {
            notifySync: false,
          });
          updatePublicShares(
            (d) => remapPublicSharesInside(d, edit.path, newPath),
            { notifySync: false },
          );
          updateFoldState((s) => remapFolds(s, edit.path, newPath));
          updatePeekState((s) => remapFolds(s, edit.path, newPath));
          setNameEdit(null);
          setNameError(null);
          await refreshOpenPageFromDisk(nextOpenPath);
          warnIfLongPath(nextTree, newPath);
          notifyStructuralChange();
        }
      } catch (err: unknown) {
        setNameError(pageErrorMessage(err));
      } finally {
        setNameBusy(false);
      }
    },
    [
      captureCurrentPlace,
      flushBeforeAction,
      notifyStructuralChange,
      openPage,
      syncNavFlags,
      updateDeviceState,
      updateFoldState,
      updatePeekState,
      warnIfLongPath,
    ],
  );

  const handleCancelNameEdit = useCallback(() => {
    setNameEdit(null);
    setNameError(null);
  }, []);

  const handleConfirmDialog = useCallback(async () => {
    const dialog = confirmStateRef.current;
    if (!dialog) return;

    setConfirmBusy(true);
    try {
      if (dialog.kind === "trash") {
        await movePathToTrash(dialog.path);
        setConfirmState(null);
        setConfirmError(null);
      } else if (dialog.kind === "delete-forever") {
        const flushed = await flushBeforeAction();
        if (!flushed) {
          setConfirmState(null);
          setConfirmError(null);
          return;
        }
        await trashRef.current!.deleteForever(dialog.item.id);
        setToast((prev) =>
          prev && prev.itemId === dialog.item.id ? null : prev,
        );
        const nextTrash = await trashRef.current!.list();
        setTrashItems(nextTrash);
        setTrashError(null);
        setConfirmState(null);
        setConfirmError(null);
        notifyStructuralChange();
      } else if (dialog.kind === "sign-out") {
        if (isWebRuntime()) {
          await autosaverRef.current?.flush();
          googleTokenCacheRef.current = null;
          googleOAuthConfigRef.current = null;
          schedulerRef.current?.cancelTimer();
          if (schedulerRef.current) {
            schedulerRef.current.paused = false;
          }
          await resetWebStorage();
          readSeqRef.current++;
          pendingPathsRef.current = new Set();
          setPendingCount(0);
          setLastError(null);
          setFolderChangedPaused(false);
          setLastSyncedAt(null);
          setConflicts([]);
          setDevices([]);
          setCompareOpen(false);
          setConflictListOpen(false);
          setTree([]);
          setOpenPath(null);
          setPageContent(null);
          setPageInitialPlace(null);
          setPageError(null);
          setSelectedPath(null);
          setTrashItems([]);
          setTrashOpen(false);
          favoritesRef.current = emptyFavorites();
          setFavorites(emptyFavorites());
          pageIconsRef.current = emptyPageIcons();
          setPageIconsData(emptyPageIcons());
          publicSharesRef.current = emptyPublicShares();
          setPublicSharesData(emptyPublicShares());
          setShareDialogPath(null);
          deviceStateRef.current = emptyDeviceState();
          foldStateRef.current = emptyFoldState();
          peekStateRef.current = emptyFoldState();
          accountRef.current = null;
          setAccount(null);
          pendingHashPathRef.current = null;
          if (typeof window !== "undefined" && window.location.hash) {
            window.history.replaceState(
              null,
              "",
              `${window.location.pathname}${window.location.search}`,
            );
          }
          setConfirmState(null);
          setConfirmError(null);
          setSetupStep("welcome");
          showNoticeToast(
            dialog.provider === "google"
              ? "Signed out of Google Drive."
              : "Signed out of GitHub.",
          );
          return;
        }
        if (dialog.provider === "google") {
          await clearToken(googleAccountKey(dialog.email));
          googleTokenCacheRef.current = null;
          googleOAuthConfigRef.current = null;
          await driveSyncStoreRef.current!.reset();
        } else {
          await clearToken(accountKey(dialog.owner, dialog.repo));
        }
        try {
          const deviceFs = deviceFileSystem();
          if ((await deviceFs.exists(SYNC_ROOT_PATH)) === "file") {
            await deviceFs.remove(SYNC_ROOT_PATH);
          }
          if ((await deviceFs.exists(CONFLICTS_PATH)) === "file") {
            await deviceFs.remove(CONFLICTS_PATH);
          }
        } catch {
          // Non-fatal
        }
        schedulerRef.current?.cancelTimer();
        if (schedulerRef.current) {
          schedulerRef.current.paused = false;
        }
        if (platform === "android") {
          void cancelSyncReminder();
        }
        pendingPathsRef.current = new Set();
        setPendingCount(0);
        setLastError(null);
        setFolderChangedPaused(false);
        setLastSyncedAt(null);
        setConflicts([]);
        setDevices([]);
        setCompareOpen(false);
        setConflictListOpen(false);
        const keptDeviceId = accountRef.current?.deviceId;
        await saveAccountToDisk(
          keptDeviceId
            ? {
                version: 1,
                mode: "device",
                deviceName: dialog.deviceName,
                deviceId: keptDeviceId,
              }
            : {
                version: 1,
                mode: "device",
                deviceName: dialog.deviceName,
              },
        );
        setConfirmState(null);
        setConfirmError(null);
        showNoticeToast(
          dialog.provider === "google"
            ? "Signed out of Google Drive."
            : "Signed out of GitHub.",
        );
      } else if (dialog.kind === "reset-sync") {
        const curAccount = accountRef.current;
        setConfirmState(null);
        setConfirmError(null);
        if (curAccount && curAccount.mode === "github") {
          await clearLocalSyncData();
          void beginGitHubSetup(curAccount, {
            origin: "reset",
            previousAccount: curAccount,
          });
        } else if (curAccount && curAccount.mode === "google") {
          await clearLocalSyncData();
          googleTokenCacheRef.current = null;
          if (schedulerRef.current) {
            schedulerRef.current.paused = false;
          }
          showNoticeToast("Sync data reset.");
          schedulerRef.current?.trigger("start");
        }
      } else if (dialog.kind === "mass-delete") {
        setConfirmState(null);
        setConfirmError(null);
        triggerSync("manual", { allowMassDelete: true });
      } else if (dialog.kind === "take-theirs") {
        setConfirmState(null);
        setConfirmError(null);
        await applyConflictResolution(dialog.conflict, "theirs");
      } else {
        const flushed = await flushBeforeAction();
        if (!flushed) {
          setConfirmState(null);
          setConfirmError(null);
          return;
        }
        await trashRef.current!.emptyTrash();
        setToast(null);
        setTrashItems([]);
        setTrashError(null);
        setConfirmState(null);
        setConfirmError(null);
        notifyStructuralChange();
      }
    } catch (err: unknown) {
      setConfirmError(pageErrorMessage(err));
      if (err instanceof PageError && err.code === "not-found") {
        try {
          const [nextTree, nextTrash] = await Promise.all([
            storeRef.current!.listTree(),
            trashRef.current!.list(),
          ]);
          setTree(nextTree);
          setTrashItems(nextTrash);
        } catch {
          // Keep showing dialog error
        }
      }
    } finally {
      setConfirmBusy(false);
    }
  }, [
    applyConflictResolution,
    beginGitHubSetup,
    clearLocalSyncData,
    flushBeforeAction,
    movePathToTrash,
    notifyStructuralChange,
    platform,
    saveAccountToDisk,
    showNoticeToast,
    triggerSync,
  ]);

  const handleCancelConfirm = useCallback(() => {
    setConfirmState(null);
    setConfirmError(null);
  }, []);

  const handleBack = useCallback(() => {
    captureCurrentPlace();
    void autosaverRef.current!.flush();
    if (window.history.state?.pageOpen) {
      window.history.back();
    } else {
      readSeqRef.current++;
      setTrashOpen(false);
      setOpenPath(null);
      setPageContent(null);
      setPageInitialPlace(null);
      setPageError(null);
      updateDeviceState((s) => setDeviceLastPage(s, null));
    }
  }, [captureCurrentPlace, updateDeviceState]);

  // Global shortcuts routed through the single resolved shortcut table (plus built-in F3 / Esc)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        setupStepRef.current !== "none" ||
        notesRootRef.current === null ||
        folderDialogOpenRef.current ||
        conflictListOpenRef.current ||
        syncLogOpenRef.current ||
        historyPathRef.current !== null ||
        confirmStateRef.current !== null ||
        secondDeviceFlowRef.current !== null ||
        movePathRef.current !== null
      ) {
        return;
      }

      if (
        e.key === "F3" &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        findOpenRef.current
      ) {
        e.preventDefault();
        e.stopPropagation();
        handleFindStep(e.shiftKey ? -1 : 1);
        return;
      }

      if (
        e.key === "Escape" &&
        findOpenRef.current &&
        !switcherOpenRef.current &&
        !cheatSheetOpenRef.current &&
        document.activeElement?.closest(".cm-editor")
      ) {
        e.preventDefault();
        e.stopPropagation();
        closeFindBar();
        return;
      }

      if (
        e.key === "F3" &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        pageMatchesRef.current !== null &&
        pageMatchesRef.current.matches.length > 0
      ) {
        e.preventDefault();
        e.stopPropagation();
        if (e.shiftKey) {
          handlePrevMatch();
        } else {
          handleNextMatch();
        }
        return;
      }

      if (
        e.key === "Escape" &&
        pageMatchesRef.current !== null &&
        !switcherOpenRef.current &&
        !cheatSheetOpenRef.current &&
        document.activeElement?.closest(".cm-editor")
      ) {
        e.preventDefault();
        e.stopPropagation();
        handleCloseMatches();
        return;
      }

      const key = keyFromKeyboardEvent(e);
      if (key === null) return;

      const command = resolvedShortcutsRef.current.byKey.get(key);
      if (!command) return;

      if (command === "cheatSheet") {
        e.preventDefault();
        e.stopPropagation();
        setMenuState(null);
        setCheatSheetOpen((prev) => !prev);
        return;
      }

      if (cheatSheetOpenRef.current) return;

      if (command === "switcher") {
        e.preventDefault();
        e.stopPropagation();
        if (switcherOpenRef.current) {
          closeSwitcher();
        } else {
          openSwitcher();
        }
        return;
      }

      if (command === "searchAll") {
        e.preventDefault();
        e.stopPropagation();
        openSearch();
        return;
      }

      if (switcherOpenRef.current) return;

      switch (command) {
        case "find":
          if (openPathRef.current !== null && !trashOpenRef.current) {
            e.preventDefault();
            e.stopPropagation();
            openFindBar({ showReplace: false });
          }
          return;
        case "replace":
          if (openPathRef.current !== null && !trashOpenRef.current) {
            e.preventDefault();
            e.stopPropagation();
            openFindBar({ showReplace: true });
          }
          return;
        case "back":
          e.preventDefault();
          e.stopPropagation();
          if (!narrowRef.current) {
            handleNavBack();
          }
          return;
        case "forward":
          e.preventDefault();
          e.stopPropagation();
          if (!narrowRef.current) {
            handleNavForward();
          }
          return;
        case "newPage":
          e.preventDefault();
          e.stopPropagation();
          startCreate("");
          return;
        case "newChildPage":
          e.preventDefault();
          e.stopPropagation();
          startCreate(trashOpenRef.current ? "" : (openPathRef.current ?? ""));
          return;
        case "sync":
          e.preventDefault();
          e.stopPropagation();
          triggerSync("manual");
          return;
        default:
          // Editor-level commands are handled by formatShortcutsExtension inside CodeMirror.
          return;
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [
    closeFindBar,
    closeSwitcher,
    handleCloseMatches,
    handleFindStep,
    handleNavBack,
    handleNavForward,
    handleNextMatch,
    handlePrevMatch,
    openFindBar,
    openSearch,
    openSwitcher,
    startCreate,
    triggerSync,
  ]);

  // Mouse back / forward buttons (buttons 3 / 4) on desktop; prevent native WebView navigation
  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 3 || e.button === 4) {
        e.preventDefault();
      }
    };
    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 3 || e.button === 4) {
        e.preventDefault();
        e.stopPropagation();
        if (
          narrowRef.current ||
          confirmStateRef.current !== null ||
          movePathRef.current !== null
        ) {
          return;
        }
        if (e.button === 3) {
          handleNavBack();
        } else {
          handleNavForward();
        }
      }
    };

    window.addEventListener("mousedown", onMouseDown, true);
    window.addEventListener("mouseup", onMouseUp, true);
    return () => {
      window.removeEventListener("mousedown", onMouseDown, true);
      window.removeEventListener("mouseup", onMouseUp, true);
    };
  }, [handleNavBack, handleNavForward]);

  // Android back gesture / browser history back
  useEffect(() => {
    const onPopState = () => {
      if (switcherOpenRef.current) {
        setSwitcherOpen(false);
        return;
      }
      if (searchOpenRef.current && searchViewingPageRef.current) {
        captureCurrentPlace();
        void autosaverRef.current!.flush();
        readSeqRef.current++;
        setSearchViewingPage(false);
        setOpenPath(null);
        setPageContent(null);
        setPageInitialPlace(null);
        setPageMatches(null);
        setPageError(null);
        updateDeviceState((s) => setDeviceLastPage(s, null));
        return;
      }
      if (searchOpenRef.current && narrowRef.current) {
        searchLoadSeqRef.current++;
        searchCorpusRef.current = null;
        setSearchOpen(false);
        setSearchViewingPage(false);
        setSearchResults([]);
        setSearchLoading(false);
        return;
      }
      if (openPathRef.current !== null || trashOpenRef.current) {
        captureCurrentPlace();
        void autosaverRef.current!.flush();
        readSeqRef.current++;
        setTrashOpen(false);
        setOpenPath(null);
        setPageContent(null);
        setPageInitialPlace(null);
        setPageMatches(null);
        setPageError(null);
        updateDeviceState((s) => setDeviceLastPage(s, null));
      }
    };

    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [captureCurrentPlace, updateDeviceState]);

  // Keep device state expanded list in sync with UI expanded set
  useEffect(() => {
    if (!deviceLoadedRef.current) return;
    if (setsMatchArray(expanded, deviceStateRef.current.expanded)) return;
    updateDeviceState((s) => setDeviceExpanded(s, expanded));
  }, [expanded, updateDeviceState]);

  const handleQuitRequested = useCallback(async () => {
    setQuitBusy(true);
    try {
      captureCurrentPlace();
      await autosaverRef.current!.flush();
      await Promise.all([
        flushDeviceState(),
        flushFoldState(),
        flushPeekState(),
      ]);

      if (autosaverRef.current!.hasPending()) {
        await cancelQuit();
        await openMainWindow();
        setQuitOverlay("save-failed");
        return;
      }

      const curAccount = accountRef.current;
      const sched = schedulerRef.current;
      const connected = curAccount?.mode === "github";
      const canSyncNow =
        connected && sched !== null && sched.online && !sched.paused;

      if (canSyncNow) {
        await refreshPendingFromDisk();
        if (
          pendingPathsRef.current.size > 0 ||
          activeSyncPromiseRef.current !== null
        ) {
          await openMainWindow();
          setQuitOverlay("syncing");
          let syncPromise = activeSyncPromiseRef.current;
          if (!syncPromise) {
            sched.trigger("closing");
            syncPromise = activeSyncPromiseRef.current;
          }
          if (syncPromise) {
            await Promise.race([
              syncPromise,
              new Promise<void>((resolve) => setTimeout(resolve, 5000)),
            ]);
          }
        }
      }

      await confirmQuit();
    } finally {
      setQuitBusy(false);
    }
  }, [
    captureCurrentPlace,
    flushDeviceState,
    flushFoldState,
    flushPeekState,
    refreshPendingFromDisk,
  ]);

  const handleRetryQuitSave = useCallback(() => {
    setQuitOverlay(null);
    void handleQuitRequested();
  }, [handleQuitRequested]);

  const handleQuitAnyway = useCallback(() => {
    setQuitOverlay(null);
    void confirmQuit();
  }, []);

  const handleCancelQuitPrompt = useCallback(() => {
    setQuitOverlay(null);
  }, []);

  const refreshReminderPermission = useCallback(async () => {
    if (platform !== "android") return;
    const perm = await getReminderPermission();
    if (perm === "granted") {
      setRemindersOff(false);
    } else if (perm === "denied" || reminderAskedRef.current) {
      setRemindersOff(true);
    } else {
      setRemindersOff(false);
    }
  }, [platform]);

  const handleAndroidLeave = useCallback(async () => {
    if (platform !== "android" || androidLeaveRunningRef.current) return;
    androidLeaveRunningRef.current = true;
    try {
      captureCurrentPlace();
      await autosaverRef.current!.flush();
      await Promise.all([
        flushDeviceState(),
        flushFoldState(),
        flushPeekState(),
      ]);

      const curAccount = accountRef.current;
      if (
        !curAccount ||
        curAccount.mode !== "github" ||
        notesRootRef.current === null
      ) {
        return;
      }

      const sched = schedulerRef.current;
      if (sched && sched.online && !sched.paused) {
        let syncPromise = activeSyncPromiseRef.current;
        if (!syncPromise) {
          sched.trigger("leave");
          syncPromise = activeSyncPromiseRef.current;
        }
        if (syncPromise) {
          await Promise.race([
            syncPromise,
            new Promise<void>((resolve) =>
              setTimeout(resolve, LEAVE_SYNC_BUDGET_MS),
            ),
          ]);
        }
      }

      const action = reminderAfterLeave(
        pendingPathsRef.current.size,
        new Date(),
      );
      if (action.kind === "cancel") {
        await cancelSyncReminder();
        return;
      }

      let perm = await getReminderPermission();
      if (perm === "prompt" && !reminderAskedRef.current) {
        reminderAskedRef.current = true;
        try {
          await deviceFileSystem().writeText(REMINDER_ASKED_PATH, "1\n");
        } catch {
          // Non-fatal
        }
        perm = await requestReminderPermission();
      }

      if (perm === "granted") {
        setRemindersOff(false);
        try {
          await scheduleSyncReminder(action.at, action.text);
        } catch (err: unknown) {
          console.error("Failed to schedule sync reminder:", err);
        }
      } else {
        setRemindersOff(true);
      }
    } finally {
      androidLeaveRunningRef.current = false;
    }
  }, [
    captureCurrentPlace,
    flushDeviceState,
    flushFoldState,
    flushPeekState,
    platform,
  ]);

  // Flush autosave/device state, listen for online/offline, visibility, tray hide, and desktop quit
  useEffect(() => {
    const onBlur = () => {
      captureCurrentPlace();
      void autosaverRef.current!.flush();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        if (platform === "android") {
          void handleAndroidLeave();
        } else {
          captureCurrentPlace();
          void autosaverRef.current!.flush();
          void flushDeviceState();
          void flushFoldState();
          void flushPeekState();
        }
      } else if (document.visibilityState === "visible") {
        if (platform === "android") {
          void refreshReminderPermission();
        }
        if (accountRef.current?.mode === "github" && notesRootRef.current !== null) {
          schedulerRef.current?.trigger("focus");
        }
      }
    };
    const onOnline = () => {
      setOnline(true);
      if (accountRef.current?.mode === "github" && notesRootRef.current !== null) {
        schedulerRef.current?.trigger("online");
      } else if (schedulerRef.current) {
        schedulerRef.current.online = true;
      }
    };
    const onOffline = () => {
      setOnline(false);
      if (schedulerRef.current) {
        schedulerRef.current.online = false;
      }
    };

    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    let disposed = false;
    let unlistenHidden: (() => void) | null = null;
    let unlistenQuit: (() => void) | null = null;

    void onMainWindowHidden(async () => {
      captureCurrentPlace();
      await autosaverRef.current!.flush();
      await Promise.all([
        flushDeviceState(),
        flushFoldState(),
        flushPeekState(),
      ]);
      if (accountRef.current?.mode === "github" && notesRootRef.current !== null) {
        schedulerRef.current?.trigger("leave");
      }
    }).then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlistenHidden = fn;
      }
    });

    void onQuitRequested(() => {
      void handleQuitRequested();
    }).then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlistenQuit = fn;
      }
    });

    return () => {
      disposed = true;
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      unlistenHidden?.();
      unlistenQuit?.();
      schedulerRef.current?.cancelTimer();
      if (deviceSaveTimerRef.current !== null) {
        clearTimeout(deviceSaveTimerRef.current);
        deviceSaveTimerRef.current = null;
      }
      if (foldSaveTimerRef.current !== null) {
        clearTimeout(foldSaveTimerRef.current);
        foldSaveTimerRef.current = null;
      }
      if (peekSaveTimerRef.current !== null) {
        clearTimeout(peekSaveTimerRef.current);
        peekSaveTimerRef.current = null;
      }
    };
  }, [
    captureCurrentPlace,
    flushDeviceState,
    flushFoldState,
    flushPeekState,
    handleAndroidLeave,
    handleQuitRequested,
    platform,
    refreshReminderPermission,
  ]);

  // Check account and configured notes folder at startup
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const deviceFs = deviceFileSystem();
        const [root, hostname, rawAccount, rawConflicts, rawLog, askedKind] =
          await Promise.all([
            getNotesRoot(),
            getDeviceHostname(),
            deviceFs
              .exists(ACCOUNT_PATH)
              .then((kind) =>
                kind === "file" ? deviceFs.readText(ACCOUNT_PATH) : null,
              )
              .catch(() => null),
            deviceFs
              .exists(CONFLICTS_PATH)
              .then((kind) =>
                kind === "file" ? deviceFs.readText(CONFLICTS_PATH) : null,
              )
              .catch(() => null),
            deviceFs
              .exists(SYNC_LOG_PATH)
              .then((kind) =>
                kind === "file" ? deviceFs.readText(SYNC_LOG_PATH) : null,
              )
              .catch(() => null),
            deviceFs.exists(REMINDER_ASKED_PATH).catch(() => null),
          ]);
        if (cancelled) return;

        reminderAskedRef.current = askedKind === "file";
        const parsedAccount = parseAccount(rawAccount);
        const parsedLog = parseSyncLog(rawLog);
        setDeviceHostname(hostname);
        setAccount(parsedAccount);
        setConflicts(parseConflicts(rawConflicts));
        setSyncLog(parsedLog);
        const lastOk = parsedLog.find((e) => e.ok);
        setLastSyncedAt(lastOk ? lastOk.at : null);
        if (platform === "android") {
          void refreshReminderPermission();
        }

        if (root !== null) {
          setNotesRootState(root);
          setLegacyNotesRoot(null);
        } else {
          const legacy =
            platform === "desktop" ? await getLegacyNotesRoot() : null;
          if (cancelled) return;
          setNotesRootState(null);
          setLegacyNotesRoot(legacy);
        }

        if (
          parsedAccount === null ||
          (isWebRuntime() && parsedAccount.mode === "device")
        ) {
          setSetupStep("welcome");
        } else if (root === null) {
          setSetupStep("choose-folder");
        } else {
          setSetupStep("none");
        }
      } catch (err: unknown) {
        console.error("Failed to check startup state:", err);
      } finally {
        if (!cancelled) {
          setRootReady(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [platform, refreshReminderPermission]);

  // Initial load: fixMissingPages(), listTree(), purgeExpired(), list trash, then restore device, fold & peek state
  useEffect(() => {
    if (!rootReady || notesRoot === null || account === null) return;

    let cancelled = false;
    const store = storeRef.current!;
    const trash = trashRef.current!;
    const deviceStore = deviceStoreRef.current!;
    const foldStore = foldStoreRef.current!;
    const peekStore = peekStoreRef.current!;

    (async () => {
      const loadedStatePromise = deviceStore.load();
      const loadedFoldsPromise = foldStore.load();
      const loadedPeeksPromise = peekStore.load();

      let nextTree: TreeNode[] = [];
      let treeLoaded = false;
      try {
        nextTree = await store.listTree();
        const hasMissing = (nodes: TreeNode[]): boolean =>
          nodes.some((n) => !n.hasFile || hasMissing(n.children));
        if (hasMissing(nextTree)) {
          await store.fixMissingPages();
          nextTree = await store.listTree();
        }
        if (cancelled) return;
        treeLoaded = true;
        setTree(nextTree);
        setTreeError(null);
      } catch (err: unknown) {
        console.error("Failed to load pages:", err);
        if (!cancelled) {
          setTreeError("Couldn't load the pages.");
        }
      }

      try {
        await trash.purgeExpired();
      } catch {
        // Carry on silently if purge fails
      }

      try {
        await purgeExpiredDiscarded(deviceFileSystem());
      } catch {
        // Carry on silently if purge fails
      }

      try {
        const items = await trash.list();
        if (!cancelled) {
          setTrashItems(items);
        }
      } catch {
        // Non-fatal on startup
      }

      try {
        await loadSettingsFromDisk();
      } catch {
        // Non-fatal on startup
      }
      if (cancelled) return;

      if (treeLoaded && platform === "desktop" && !isWebRuntime()) {
        const over = longPaths(
          notesRoot,
          flattenTreePaths(nextTree).map((p) => `${p}.md`),
        );
        if (over.length > 0) {
          showNoticeToast(
            over.length === 1
              ? "1 page has a file path over 259 characters. Other Windows programs may not open it."
              : `${over.length} pages have file paths over 259 characters. Other Windows programs may not open them.`,
          );
        }
      }

      const [loadedState, loadedFolds, loadedPeeks] = await Promise.all([
        loadedStatePromise,
        loadedFoldsPromise,
        loadedPeeksPromise,
      ]);
      if (cancelled) return;

      const pruned = treeLoaded
        ? pruneToTree(loadedState, nextTree)
        : loadedState;
      deviceStateRef.current = pruned;
      deviceLoadedRef.current = true;
      setSidebarWidthState(pruned.sidebarWidth ?? DEFAULT_SIDEBAR_WIDTH);
      setPlacesTick((n) => n + 1);

      await loadFavoritesFromDisk();
      await loadPageIconsFromDisk();
      await loadPublicSharesFromDisk();
      if (cancelled) return;
      if (treeLoaded) {
        const prunedFavs = pruneFavoritesToTree(favoritesRef.current, nextTree);
        if (
          serializeFavorites(prunedFavs) !==
          serializeFavorites(favoritesRef.current)
        ) {
          favoritesRef.current = prunedFavs;
          setFavorites(prunedFavs);
          void favoritesStoreRef.current!.save(prunedFavs).catch(() => {});
        }
        const prunedIcons = prunePageIconsToTree(
          pageIconsRef.current,
          nextTree,
        );
        if (
          serializePageIcons(prunedIcons) !==
          serializePageIcons(pageIconsRef.current)
        ) {
          pageIconsRef.current = prunedIcons;
          setPageIconsData(prunedIcons);
          void pageIconsStoreRef.current!.save(prunedIcons).catch(() => {});
        }
        const prunedShares = prunePublicSharesToTree(
          publicSharesRef.current,
          nextTree,
        );
        if (
          serializePublicShares(prunedShares) !==
          serializePublicShares(publicSharesRef.current)
        ) {
          publicSharesRef.current = prunedShares;
          setPublicSharesData(prunedShares);
          void publicSharesStoreRef.current!.save(prunedShares).catch(() => {});
        }
      }

      const prunedFolds = treeLoaded
        ? pruneFolds(loadedFolds, nextTree)
        : loadedFolds;
      foldStateRef.current = prunedFolds;
      foldLoadedRef.current = true;

      const prunedPeeks = treeLoaded
        ? pruneFolds(loadedPeeks, nextTree)
        : loadedPeeks;
      peekStateRef.current = prunedPeeks;
      peekLoadedRef.current = true;

      if (treeLoaded) {
        setExpanded(new Set(pruned.expanded));
        const hashTarget = isWebRuntime() ? pendingHashPathRef.current : null;
        if (
          hashTarget !== null &&
          findNodeByPath(nextTree, hashTarget) !== null
        ) {
          pendingHashPathRef.current = null;
          openPage(hashTarget, {
            initialPlace: placeOf(pruned, hashTarget),
            recordLastPage: false,
          });
        } else if (pruned.lastPage !== null) {
          openPage(pruned.lastPage, {
            initialPlace: placeOf(pruned, pruned.lastPage),
            recordLastPage: false,
          });
        } else if (
          isWebRuntime() &&
          account.mode === "demo" &&
          findNodeByPath(nextTree, DEMO_START_PAGE) !== null
        ) {
          openPage(DEMO_START_PAGE, { recordLastPage: false });
        }
        if (serializeDeviceState(pruned) !== serializeDeviceState(loadedState)) {
          scheduleDeviceSave();
        }
        if (serializeFoldState(prunedFolds) !== serializeFoldState(loadedFolds)) {
          scheduleFoldSave();
        }
        if (serializeFoldState(prunedPeeks) !== serializeFoldState(loadedPeeks)) {
          schedulePeekSave();
        }
        if (account.mode === "github" || account.mode === "google") {
          if (account.mode === "github") {
            await refreshDevicesFromDisk();
          } else {
            setDevices([]);
          }
          await refreshPendingFromDisk();
          if (skipNextStartupSyncRef.current) {
            skipNextStartupSyncRef.current = false;
          } else if (!cancelled && !gitHubSetupActiveRef.current) {
            schedulerRef.current?.trigger("start");
          }
        } else {
          setDevices([]);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    account,
    loadSettingsFromDisk,
    notesRoot,
    openPage,
    platform,
    refreshDevicesFromDisk,
    refreshPendingFromDisk,
    rootGeneration,
    rootReady,
    scheduleDeviceSave,
    scheduleFoldSave,
    schedulePeekSave,
    showNoticeToast,
  ]);

  // Auto-record/update deployed HTTPS web origin into synced `.notes-editor/shares.json` for Desktop/Android
  useEffect(() => {
    if (!isWebRuntime() || !rootReady || notesRoot === null) return;
    if (account?.mode !== "google" && account?.mode !== "github") return;
    if (!publicSharesLoadedRef.current) return;
    if (typeof window === "undefined") return;
    if (!window.location.origin.startsWith("https://")) return;
    const normalized = normalizeWebAppUrl(window.location.origin);
    if (!normalized || normalized === publicSharesData.webUrl) return;
    updatePublicShares((d) => setPublicSharesWebUrl(d, normalized));
  }, [account, notesRoot, publicSharesData.webUrl, rootReady, updatePublicShares]);

  // Keep personal `#/page/<encoded-path>` URL hash in sync with open page on web
  useEffect(() => {
    if (
      !isWebRuntime() ||
      publicShareId !== null ||
      setupStep !== "none" ||
      openPath === null
    ) {
      return;
    }
    const nextHash = buildPersonalPageHash(openPath);
    if (nextHash && window.location.hash !== nextHash) {
      window.history.replaceState(null, "", nextHash);
    }
  }, [openPath, publicShareId, setupStep]);

  // Listen to browser hash navigation for public (`#/p/...`) and personal (`#/page/...`) web links
  useEffect(() => {
    if (!isWebRuntime()) return;
    const onHashChange = () => {
      const nextPublicId = parsePublicShareHash(window.location.hash);
      setPublicShareId(nextPublicId);
      if (nextPublicId !== null) return;

      const target = parsePersonalPageHash(window.location.hash);
      if (!target) return;
      if (!accountRef.current || setupStepRef.current !== "none") {
        pendingHashPathRef.current = target;
        return;
      }
      if (target === openPathRef.current) return;
      if (findNodeByPath(treeRef.current, target) !== null) {
        openPage(target);
      } else {
        showNoticeToast("That page wasn't found in this workspace.");
      }
    };
    window.addEventListener("hashchange", onHashChange);
    return () => {
      window.removeEventListener("hashchange", onHashChange);
    };
  }, [openPage, showNoticeToast]);

  // Register global instant-capture shortcut on desktop whenever the resolved capture key changes
  const captureKey =
    platform === "desktop" && !isWebRuntime()
      ? (resolvedShortcuts.byCommand.capture ?? null)
      : null;

  useEffect(() => {
    if (platform !== "desktop" || isWebRuntime()) return;
    let cancelled = false;
    void registerCaptureShortcut(captureKey).catch(() => {
      if (!cancelled && captureKey) {
        showNoticeToast(
          `${captureKey} is used by another app; change \`capture\` in settings.`,
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [captureKey, platform, showNoticeToast]);

  // Live-update tree and open Inbox page immediately when instant capture writes a note
  useEffect(() => {
    if (platform !== "desktop" || isWebRuntime()) return;
    let disposed = false;
    let unlisten: (() => void) | null = null;

    void onInboxCaptured((pagePath) => {
      if (notesRootRef.current === null) return;
      const store = storeRef.current!;
      (async () => {
        try {
          const nextTree = await store.listTree();
          setTree(nextTree);
          setTreeError(null);
          notifyStructuralChange();

          if (openPathRef.current !== pagePath) return;
          if (autosaverRef.current!.hasPending(pagePath)) return;

          const seq = ++readSeqRef.current;
          const diskText = await store.read(pagePath);
          if (readSeqRef.current !== seq) return;
          if (autosaverRef.current!.hasPending(pagePath)) return;

          const currentEditorText = editorRef.current?.getText();
          if (currentEditorText !== null && currentEditorText !== undefined) {
            if (diskText !== currentEditorText) {
              editorRef.current?.replaceExternalText(diskText);
            }
          } else {
            setPageContent(diskText);
            setLoadVersion((v) => v + 1);
          }
        } catch (err: unknown) {
          console.error("Failed to refresh after instant capture:", err);
        }
      })();
    }).then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlisten = fn;
      }
    });

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [notifyStructuralChange, platform]);

  // Reload tree, settings, trash count, and (if no unsaved changes) open page when window regains focus
  useEffect(() => {
    const onFocus = () => {
      if (notesRootRef.current === null) return;
      if (accountRef.current?.mode === "github") {
        schedulerRef.current?.trigger("focus");
      }
      const store = storeRef.current!;
      (async () => {
        try {
          await loadSettingsFromDisk();
          await loadFavoritesFromDisk();
          await loadPageIconsFromDisk();
          const nextTree = await store.listTree();
          setTree(nextTree);
          setTreeError(null);

          await refreshTrashList();

          const currentOpen = openPathRef.current;
          if (currentOpen === null) return;

          // Keep the editor untouched while the open page has unsaved text
          if (autosaverRef.current!.hasPending(currentOpen)) {
            return;
          }

          if (!treeContains(nextTree, currentOpen)) {
            readSeqRef.current++;
            setOpenPath(null);
            setPageContent(null);
            setPageInitialPlace(null);
            setPageError(null);
            updateDeviceState((s) => setDeviceLastPage(s, null));
            return;
          }

          const seq = ++readSeqRef.current;
          try {
            const diskText = await store.read(currentOpen);
            if (readSeqRef.current !== seq) return;
            if (autosaverRef.current!.hasPending(currentOpen)) return;

            const currentEditorText = editorRef.current?.getText();
            if (currentEditorText !== null && currentEditorText !== undefined) {
              if (diskText !== currentEditorText) {
                editorRef.current?.replaceExternalText(diskText);
              }
            } else {
              setPageContent(diskText);
              setLoadVersion((v) => v + 1);
            }
          } catch (err: unknown) {
            if (readSeqRef.current !== seq) return;
            if (err instanceof PageError && err.code === "not-found") {
              setOpenPath(null);
              setPageContent(null);
              setPageInitialPlace(null);
              setPageError(null);
              updateDeviceState((s) => setDeviceLastPage(s, null));
              return;
            }
            console.error("Failed to reload open page on focus:", err);
            setPageError("Couldn't open this page.");
          }
        } catch (err: unknown) {
          console.error("Failed to reload pages on focus:", err);
          setTreeError("Couldn't load the pages.");
        }
      })();
    };

    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [loadSettingsFromDisk, refreshTrashList, updateDeviceState]);

  const handleToggleExpand = useCallback((path: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  }, []);

  const handleNavigate = useCallback(
    (key: NavKey) => {
      const result = navigateTree(tree, expanded, selectedPath, key);
      setSelectedPath(result.selected);
      setExpanded(result.expanded);
    },
    [tree, expanded, selectedPath],
  );

  const handleFillSampleNotes = useCallback(async () => {
    if (!import.meta.env.DEV) return;
    if (notesRootRef.current === null) return;
    const fs = fsRef.current!;
    const existing = await listSiblingNames(fs, "");
    if (existing.length > 0) {
      showNoticeToast("Fill with sample notes only works on an empty folder.");
      return;
    }
    try {
      const { generateSampleNotes } = await import("../core/sample-notes");
      const files = generateSampleNotes();
      for (const [rel, text] of Object.entries(files)) {
        await fs.writeText(rel, text);
      }
      const nextTree = await storeRef.current!.listTree();
      setTree(nextTree);
      setTreeError(null);
      showNoticeToast(`Created ${Object.keys(files).length} sample pages.`);
    } catch (err: unknown) {
      showNoticeToast(errorText(err, "Couldn't create sample notes."));
    }
  }, [showNoticeToast]);

  const handleOpenRowMenu = useCallback(
    (path: string, anchor: { x: number; y: number } | null) => {
      setNameEdit(null);
      setNameError(null);
      setMenuState({ path, anchor });
    },
    [],
  );

  const handleOpenPageMenu = useCallback((path: string) => {
    setNameEdit(null);
    setNameError(null);
    setMenuState({ path, anchor: null, fromPageHeader: true });
  }, []);

  const conflictPaths = useMemo(() => {
    const set = new Set<string>();
    for (const c of conflicts) {
      if (isPagePath(c.path)) {
        set.add(c.path.slice(0, -3));
      }
    }
    return set;
  }, [conflicts]);

  const activeConflict = useMemo(() => {
    if (openPath === null) return null;
    const md = `${openPath}.md`;
    return conflicts.find((c) => c.path === md) ?? null;
  }, [conflicts, openPath]);

  useEffect(() => {
    setCompareOpen(false);
  }, [openPath, activeConflict?.path]);

  const currentSyncStatus = useMemo(
    () =>
      syncStatus({
        connected: account?.mode === "github" || account?.mode === "google",
        online,
        syncing,
        pending: pendingCount,
        conflicts: conflicts.length,
        lastError,
      }),
    [account?.mode, conflicts.length, lastError, online, pendingCount, syncing],
  );

  const showTree =
    !narrow || (openPath === null && !trashOpen && !searchOpen);
  const showSearchModal = searchOpen && !(narrow && searchViewingPage);
  const showTrash = trashOpen;
  const showPage = !trashOpen && (!narrow || openPath !== null);

  const visibleFavoritePaths = useMemo(
    () => pruneFavoritesToTree(favorites, tree).paths,
    [favorites, tree],
  );
  const recentPaths = useMemo(
    () =>
      recentPagesFromPlaces(
        (deviceStateRef.current.recent ?? []).map((path) => ({ path })),
        tree,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tree, openPath, placesTick],
  );

  const nameDialogTitle =
    nameEdit?.mode === "rename"
      ? "Rename page"
      : nameEdit?.mode === "create" && nameEdit.parent !== ""
        ? "New sub-page"
        : "New page";

  let confirmProps: {
    title: string;
    body?: string | null;
    details?: ReactNode;
    muted?: string | null;
    confirmLabel: string;
    secondaryAction?: {
      label: string;
      onAction: () => Promise<void>;
    };
  } | null = null;

  if (confirmState) {
    if (confirmState.kind === "trash") {
      const count = confirmState.subPageCount;
      confirmProps = {
        title: `Delete "${confirmState.name}"?`,
        body:
          count === 1
            ? "Its 1 sub-page will be moved to the trash too."
            : `Its ${count} sub-pages will be moved to the trash too.`,
        muted: null,
        confirmLabel: "Delete",
      };
    } else if (confirmState.kind === "delete-forever") {
      confirmProps = {
        title: `Delete "${confirmState.item.title}" for good?`,
        body: null,
        muted: "This can't be undone.",
        confirmLabel: "Delete forever",
      };
    } else if (confirmState.kind === "sign-out") {
      confirmProps = {
        title:
          confirmState.provider === "google"
            ? "Sign out of Google Drive?"
            : "Sign out of GitHub?",
        body: "Your token will be removed from this device and the app will switch to device-only mode. Local notes stay untouched.",
        muted: null,
        confirmLabel: "Sign out",
      };
    } else if (confirmState.kind === "reset-sync") {
      confirmProps = {
        title: "Reset sync data?",
        body:
          account?.mode === "google"
            ? "This clears the sync history on this device and reconnects to Google Drive. Nothing will be deleted on either side; any pages that differ will appear as conflicts."
            : "This clears the sync history on this device and reconnects to GitHub. Nothing will be deleted on either side; any pages that differ will appear as conflicts.",
        muted: null,
        confirmLabel: "Reset sync data",
      };
    } else if (confirmState.kind === "mass-delete") {
      const folderSummaries = summarizeDeletingPages(confirmState.deletingPages);
      const MAX_LISTED = 500;
      const shownPages = confirmState.deletingPages.slice(0, MAX_LISTED);
      const remainingPages = Math.max(
        0,
        confirmState.deletingPages.length - MAX_LISTED,
      );
      confirmProps = {
        title: "Delete pages on GitHub?",
        body: confirmState.message,
        details: (
          <div className="mass-delete-details">
            {confirmState.uploadingCount > 0 && (
              <div className="mass-delete-upload-note">
                Also uploading {confirmState.uploadingCount} new or updated{" "}
                {confirmState.uploadingCount === 1 ? "page" : "pages"} in this
                sync.
              </div>
            )}
            {folderSummaries.length > 0 && (
              <div
                className="mass-delete-folders"
                aria-label="Folders affected"
              >
                {folderSummaries.map((entry) => (
                  <span key={entry.folder} className="mass-delete-folder-chip">
                    <span className="mass-delete-folder-name">
                      {entry.folder}
                    </span>
                    <span className="mass-delete-folder-count">
                      {" "}
                      — {entry.count} {entry.count === 1 ? "page" : "pages"}
                    </span>
                  </span>
                ))}
              </div>
            )}
            {shownPages.length > 0 && (
              <div
                className="mass-delete-list"
                role="list"
                aria-label="Pages to be deleted on GitHub"
              >
                {shownPages.map((p) => (
                  <div key={p} role="listitem" className="mass-delete-item">
                    {p}
                  </div>
                ))}
                {remainingPages > 0 && (
                  <div className="mass-delete-more">
                    … and {remainingPages} more
                  </div>
                )}
              </div>
            )}
          </div>
        ),
        muted:
          "Canceling pauses auto-sync until you click Sync now or Reset sync data.",
        confirmLabel: "Delete them",
      };
    } else if (confirmState.kind === "take-theirs") {
      const targetConflict = confirmState.conflict;
      confirmProps = {
        title: "Replace your version?",
        body: "Your version of this page will be replaced. Keep both instead?",
        muted: null,
        confirmLabel: "Take theirs",
        secondaryAction: {
          label: "Keep both",
          onAction: async () => {
            setConfirmState(null);
            setConfirmError(null);
            await applyConflictResolution(targetConflict, "both");
          },
        },
      };
    } else {
      const n = confirmState.count;
      confirmProps = {
        title: "Empty the trash?",
        body: `${n} ${n === 1 ? "page" : "pages"} will be deleted for good. This can't be undone.`,
        muted: null,
        confirmLabel: "Empty trash",
      };
    }
  }

  if (isWebRuntime() && publicShareId !== null) {
    return (
      <PublicNoteView
        shareId={publicShareId}
        onOpenApp={() => {
          setPublicShareId(null);
          if (typeof window !== "undefined" && window.location.hash) {
            window.history.replaceState(
              null,
              "",
              `${window.location.pathname}${window.location.search}`,
            );
          }
        }}
      />
    );
  }

  if (!rootReady) {
    return <div className="app-layout" />;
  }

  const defaultName = isWebRuntime()
    ? "Web browser"
    : defaultDeviceName(devicePlatform, deviceHostname);

  const secondDeviceDialogNode = secondDeviceFlow ? (
    secondDeviceFlow.stage === "checking" ? (
      <SecondDeviceDialog
        stage="checking"
        repoLabel={`${secondDeviceFlow.candidate.owner}/${secondDeviceFlow.candidate.repo}`}
      />
    ) : secondDeviceFlow.stage === "foreign" ? (
      <SecondDeviceDialog
        stage="foreign"
        repoLabel={`${secondDeviceFlow.candidate.owner}/${secondDeviceFlow.candidate.repo}`}
        busy={secondDeviceBusy}
        error={secondDeviceError}
        onUseForeign={() => void handleUseForeignRepo()}
        onChooseAnotherRepo={() => void handleChooseAnotherRepo()}
      />
    ) : (
      <SecondDeviceDialog
        stage="choice"
        repoLabel={`${secondDeviceFlow.candidate.owner}/${secondDeviceFlow.candidate.repo}`}
        localPageCount={secondDeviceFlow.localPagePaths.length}
        importFolder={secondDeviceFlow.importFolder}
        busy={secondDeviceBusy}
        error={secondDeviceError}
        onChoose={(choice) => void handleSecondDeviceChoice(choice)}
      />
    )
  ) : null;

  if (setupStep === "welcome") {
    return (
      <div className="app-layout">
        <WelcomeScreen
          webMode={isWebRuntime()}
          onChooseDeviceOnly={() => void handleChooseDeviceOnly()}
          onChooseGoogle={() => setSetupStep("connect-google")}
          onChooseGitHub={() => setSetupStep("connect-github")}
          onTryDemo={isWebRuntime() ? () => void handleTryDemo() : undefined}
        />
        {toast && <Toast message={toast.message} />}
      </div>
    );
  }

  if (setupStep === "connect-google") {
    return (
      <div className="app-layout">
        <ConnectGoogleScreen
          defaultDeviceNameValue={defaultName}
          backLabel={account === null ? "Back" : "Cancel"}
          onConnected={handleGoogleConnected}
          onBack={() => setSetupStep(account === null ? "welcome" : "none")}
        />
        {toast && <Toast message={toast.message} />}
      </div>
    );
  }

  if (setupStep === "connect-github" || setupStep === "update-token") {
    const githubAccount = account?.mode === "github" ? account : null;
    return (
      <div className="app-layout">
        <ConnectGitHubScreen
          mode={setupStep === "update-token" ? "update-token" : "connect"}
          defaultDeviceNameValue={defaultName}
          initialAccount={
            setupStep === "update-token" ? githubAccount : null
          }
          backLabel={account === null ? "Back" : "Cancel"}
          onConnected={handleGitHubConnected}
          onBack={() => setSetupStep(account === null ? "welcome" : "none")}
        />
        {secondDeviceDialogNode}
        {toast && <Toast message={toast.message} />}
      </div>
    );
  }

  if (setupStep === "choose-folder" || notesRoot === null) {
    return (
      <div className="app-layout">
        <ChooseFolderScreen
          legacyRoot={legacyNotesRoot}
          busy={folderBusy}
          error={folderError}
          onChooseFolder={() => void handleChooseNotesFolder(null)}
          onUseLegacyFolder={
            legacyNotesRoot
              ? () => void handleChooseNotesFolder(legacyNotesRoot)
              : undefined
          }
          onBack={
            account === null || pendingConnectRef.current !== null
              ? () => {
                  const pending = pendingConnectRef.current;
                  pendingConnectRef.current = null;
                  if (pending) {
                    const prev = pending.previousAccount;
                    const sameRepo =
                      prev?.mode === "github" &&
                      prev.owner === pending.account.owner &&
                      prev.repo === pending.account.repo;
                    if (!sameRepo) {
                      void clearToken(
                        accountKey(
                          pending.account.owner,
                          pending.account.repo,
                        ),
                      ).catch(() => {});
                    }
                    setFolderError(null);
                    setSetupStep("connect-github");
                    return;
                  }
                  setPendingDeviceMode(false);
                  setFolderError(null);
                  setSetupStep("welcome");
                }
              : undefined
          }
        />
      </div>
    );
  }

  const showDemoBanner = isWebRuntime() && account?.mode === "demo";
  const canShare =
    isWebRuntime() || account?.mode === "google" || account?.mode === "github";
  const effectiveWebUrl = resolveEffectiveWebUrl({
    isWeb: isWebRuntime(),
    currentHref: typeof window !== "undefined" ? window.location.href : null,
    syncedWebUrl: publicSharesData.webUrl ?? null,
    defaultWebUrl: ENV_DEFAULT_WEB_APP_URL,
  });

  return (
    <div className={showDemoBanner ? "app-shell" : "app-layout"}>
      {showDemoBanner && (
        <div className="demo-banner" role="region" aria-label="Demo mode">
          <span className="demo-banner-text">
            Demo mode — changes stay in this browser.
          </span>
          <div className="demo-banner-actions">
            <button
              type="button"
              className="demo-banner-btn"
              disabled={demoBusy}
              onClick={() => void handleResetDemo()}
            >
              Reset demo
            </button>
            <button
              type="button"
              className="demo-banner-btn demo-banner-btn-primary"
              disabled={demoBusy}
              onClick={() => setSetupStep("welcome")}
            >
              Connect my account
            </button>
          </div>
        </div>
      )}
      <div className={showDemoBanner ? "app-layout" : "app-layout-inner"}>
      {showTree && (
        <PageTree
          tree={tree}
          expanded={expanded}
          openPath={openPath}
          selectedPath={selectedPath}
          narrow={narrow}
          error={treeError}
          inlineEdit={nameEdit}
          inlineError={nameError}
          menuTargetPath={menuState?.path ?? null}
          trashCount={trashItems.length}
          trashOpen={trashOpen}
          favoritePaths={visibleFavoritePaths}
          recentPaths={recentPaths}
          pageIcons={pageIconsData.icons}
          onOpenIconPicker={handleOpenIconPicker}
          onRemoveRecent={handleRemoveRecent}
          onClearRecent={handleClearRecent}
          sidebarWidth={sidebarWidth}
          onSidebarWidthChange={handleSidebarWidthChange}
          onOpenSearch={() => openSearch()}
          onOpenShortcuts={() => setCheatSheetOpen(true)}
          onToggleExpand={handleToggleExpand}
          onOpenPage={openPage}
          onSelectPath={setSelectedPath}
          onNavigate={handleNavigate}
          onNewTopLevel={() => startCreate("")}
          onOpenSwitcher={openSwitcher}
          onOpenRowMenu={handleOpenRowMenu}
          onMovePage={handleDropMove}
          onStartRename={startRename}
          onStartDelete={startDelete}
          onSubmitInlineEdit={handleSubmitNameEdit}
          onCancelInlineEdit={handleCancelNameEdit}
          onClearInlineError={() => setNameError(null)}
          onOpenTrash={openTrash}
          account={account}
          devices={devices}
          onOpenAppMenu={() => void refreshDevicesFromDisk()}
          onConnectGoogle={() => setSetupStep("connect-google")}
          onConnectGitHub={() => setSetupStep("connect-github")}
          onUpdateToken={() => setSetupStep("update-token")}
          onResetSyncData={() => {
            if (account?.mode !== "github" && account?.mode !== "google") return;
            setConfirmError(null);
            setConfirmState({ kind: "reset-sync" });
          }}
          onSignOut={() => {
            if (account?.mode === "github") {
              setConfirmError(null);
              setConfirmState({
                kind: "sign-out",
                provider: "github",
                owner: account.owner,
                repo: account.repo,
                deviceName: account.deviceName,
              });
            } else if (account?.mode === "google") {
              setConfirmError(null);
              setConfirmState({
                kind: "sign-out",
                provider: "google",
                email: account.email,
                deviceName: account.deviceName,
              });
            }
          }}
          onOpenNotesFolder={
            platform === "desktop" && !isWebRuntime()
              ? () => {
                  setFolderError(null);
                  setFolderDialogOpen(true);
                }
              : undefined
          }
          onImportFromNotion={() => {
            void flushBeforeAction().then((ok) => {
              if (ok) {
                setNotionImportOpen(true);
              }
            });
          }}
          onFillSampleNotes={
            import.meta.env.DEV ? () => void handleFillSampleNotes() : undefined
          }
          canFillSampleNotes={import.meta.env.DEV && tree.length === 0}
          conflictPaths={conflictPaths}
          syncStatus={currentSyncStatus}
          lastSyncedAt={lastSyncedAt}
          conflictCount={conflicts.length}
          syncLogCount={syncLog.length}
          remindersOff={remindersOff}
          folderChangedPaused={folderChangedPaused}
          onSyncNow={() => triggerSync("manual")}
          onShowConflicts={() => setConflictListOpen(true)}
          onOpenSyncLog={() => setSyncLogOpen(true)}
          onOpenNotificationSettings={
            platform === "android"
              ? () => {
                  void openNotificationSettings().catch(() => {});
                }
              : undefined
          }
          onSetupSyncForFolder={() => void handleSetupSyncForFolder()}
        />
      )}
      {showTrash && (
        <TrashView
          items={trashItems}
          error={trashError}
          narrow={narrow}
          busy={trashBusy}
          canNavBack={canNavBack}
          canNavForward={canNavForward}
          onNavBack={handleNavBack}
          onNavForward={handleNavForward}
          onBack={handleBack}
          onRestore={(item) => void handleRestore(item.id)}
          onDeleteForever={(item) => {
            setConfirmError(null);
            setConfirmState({ kind: "delete-forever", item });
          }}
          onEmptyTrash={() => {
            if (trashItems.length === 0) return;
            setConfirmError(null);
            setConfirmState({ kind: "empty-trash", count: trashItems.length });
          }}
        />
      )}
      {showPage && (
        <PageView
          openPath={openPath}
          content={pageContent}
          initialPlace={pageInitialPlace}
          initialFolds={pageInitialFolds}
          initialPeeks={pageInitialPeeks}
          loadVersion={loadVersion}
          error={pageError}
          saveError={saveError}
          narrow={narrow}
          canNavBack={canNavBack}
          canNavForward={canNavForward}
          onNavBack={handleNavBack}
          onNavForward={handleNavForward}
          editorRef={editorRef}
          listIndent={settings.listIndent}
          shortcutsByKey={resolvedShortcuts.byKey}
          matchHighlight={
            findOpen
              ? {
                  matches: findMatchesList,
                  activeIndex: findActiveIndex,
                  jumpSeq: findJumpSeq,
                }
              : pageMatches && pageMatches.path === openPath
                ? pageMatches
                : null
          }
          findBar={
            findOpen
              ? {
                  query: findQuery,
                  replacement: findReplacement,
                  showReplace: findShowReplace,
                  options: findOptions,
                  matchCount: findMatchesList.length,
                  activeIndex: findActiveIndex,
                  focusTrigger: findFocusTrigger,
                  focusTarget: findFocusTarget,
                  onQueryChange: handleFindQueryChange,
                  onReplacementChange: setFindReplacement,
                  onToggleMatchCase: handleToggleMatchCase,
                  onToggleWholeWord: handleToggleWholeWord,
                  onPrev: () => handleFindStep(-1),
                  onNext: () => handleFindStep(1),
                  onReplace: handleFindReplace,
                  onReplaceAll: handleFindReplaceAll,
                  onClose: closeFindBar,
                }
              : null
          }
          onPrevMatch={handlePrevMatch}
          onNextMatch={handleNextMatch}
          onCloseMatches={handleCloseMatches}
          onChange={handleEditorChange}
          onPlaceChange={handleEditorPlaceChange}
          onFoldsChange={handleEditorFoldsChange}
          onPeeksChange={handleEditorPeeksChange}
          tree={tree}
          recentPages={deviceStateRef.current.places.map((p) => p.path)}
          onOpenPageLink={(target) => void handleOpenPageLink(target)}
          onOpenPage={openPage}
          onCopyPath={(displayPath) => void handleCopyPath(displayPath)}
          onCopyLink={(p) => void handleCopyLink(p)}
          onCopyWebLink={
            effectiveWebUrl !== null
              ? (p) => void handleCopyWebLink(p)
              : undefined
          }
          onOpenShare={
            canShare && openPath !== null
              ? () => void handleOpenShare(openPath)
              : undefined
          }
          isPublicShared={
            canShare &&
            openPath !== null &&
            getPublicShare(publicSharesData, openPath) !== null
          }
          onBack={handleBack}
          onOpenPageMenu={handleOpenPageMenu}
          isFavorite={openPath !== null && isFavorite(favorites, openPath)}
          onToggleFavorite={
            openPath !== null
              ? () => handleToggleFavorite(openPath)
              : undefined
          }
          pageIcons={pageIconsData.icons}
          pageIcon={openPath !== null ? getPageIcon(pageIconsData, openPath) : null}
          onOpenIconPicker={
            openPath !== null
              ? (anchor) => handleOpenIconPicker(openPath, anchor)
              : undefined
          }
          onInsertImage={() => {
            void pickImageFiles().then((files) => {
              if (files.length > 0) {
                return editorRef.current?.insertImageFiles(files);
              }
            });
          }}
          onAttachFile={() => {
            void pickAttachmentFiles().then((files) => {
              if (files.length > 0) {
                return editorRef.current?.attachFiles(files);
              }
            });
          }}
          onAssetAdded={notifyStructuralChange}
          onNotice={showNoticeToast}
          conflict={activeConflict}
          compareOpen={compareOpen}
          compareLocalText={compareLocalText}
          conflictBusy={conflictBusy}
          onToggleCompare={handleToggleCompare}
          onKeepMine={
            activeConflict
              ? () => void applyConflictResolution(activeConflict, "mine")
              : undefined
          }
          onTakeTheirs={
            activeConflict
              ? () => {
                  setConfirmError(null);
                  setConfirmState({
                    kind: "take-theirs",
                    conflict: activeConflict,
                  });
                }
              : undefined
          }
          onKeepBoth={
            activeConflict
              ? () => void applyConflictResolution(activeConflict, "both")
              : undefined
          }
          syncing={currentSyncStatus.kind === "syncing"}
          hasPages={tree.length > 0}
          onNewPage={() => startCreate("")}
        />
      )}
      {showSearchModal && (
        <SearchPanel
          query={searchQuery}
          results={searchResults}
          recentPaths={recentPaths}
          pageIcons={pageIconsData.icons}
          loading={searchLoading}
          narrow={narrow}
          focusTrigger={searchFocusTrigger}
          onQueryChange={setSearchQuery}
          onOpenResult={handleOpenSearchResult}
          onClose={closeSearch}
        />
      )}
      {menuState && (
        <RowMenu
          narrow={narrow}
          anchor={menuState.anchor}
          isFavorite={isFavorite(favorites, menuState.path)}
          onToggleFavorite={() => {
            const target = menuState.path;
            setMenuState(null);
            handleToggleFavorite(target);
          }}
          hasIcon={getPageIcon(pageIconsData, menuState.path) !== null}
          onChangeIcon={() => {
            const target = menuState.path;
            const anchor = menuState.anchor;
            setMenuState(null);
            handleOpenIconPicker(target, narrow ? null : anchor);
          }}
          onFindInPage={
            menuState.fromPageHeader
              ? () => openFindBar({ showReplace: true, forceFocusFind: true })
              : undefined
          }
          onInsertImage={
            menuState.fromPageHeader
              ? () => {
                  setMenuState(null);
                  void pickImageFiles().then((files) => {
                    if (files.length > 0) {
                      return editorRef.current?.insertImageFiles(files);
                    }
                  });
                }
              : undefined
          }
          onAttachFile={
            menuState.fromPageHeader
              ? () => {
                  setMenuState(null);
                  void pickAttachmentFiles().then((files) => {
                    if (files.length > 0) {
                      return editorRef.current?.attachFiles(files);
                    }
                  });
                }
              : undefined
          }
          onKeyboardShortcuts={
            menuState.fromPageHeader
              ? () => {
                  setMenuState(null);
                  setCheatSheetOpen(true);
                }
              : undefined
          }
          onNewSubPage={() => startCreate(menuState.path)}
          onRename={() => startRename(menuState.path)}
          onDuplicate={() => startDuplicate(menuState.path)}
          onCopyLink={() => void handleCopyLink(menuState.path)}
          onCopyWebLink={
            effectiveWebUrl !== null
              ? () => void handleCopyWebLink(menuState.path)
              : undefined
          }
          onShare={
            canShare ? () => void handleOpenShare(menuState.path) : undefined
          }
          onCopyFormatted={() => void handleCopyFormatted(menuState.path)}
          onHistory={() => {
            const target = menuState.path;
            setMenuState(null);
            setNameEdit(null);
            setNameError(null);
            setHistoryPath(target);
          }}
          onMoveTo={() => startMove(menuState.path)}
          onDelete={() => startDelete(menuState.path)}
          onClose={() => setMenuState(null)}
        />
      )}
      {duplicateDialog !== null && (
        <ConfirmDialog
          title={`Duplicate "${pageTitleFromPath(duplicateDialog.path)}"?`}
          body={
            duplicateDialog.subCount === 1
              ? "Include its 1 sub-page?"
              : `Include its ${duplicateDialog.subCount} sub-pages?`
          }
          confirmLabel={
            duplicateDialog.subCount === 1
              ? "With 1 sub-page"
              : `With ${duplicateDialog.subCount} sub-pages`
          }
          confirmTone="primary"
          secondaryAction={{
            label: "This page only",
            tone: "neutral",
            onAction: () => runDuplicate(duplicateDialog.path, false, true),
          }}
          error={duplicateError}
          busy={duplicateBusy}
          onConfirm={() => runDuplicate(duplicateDialog.path, true, true)}
          onCancel={() => {
            setDuplicateDialog(null);
            setDuplicateError(null);
          }}
        />
      )}
      {movePath !== null && (
        <MoveDialog
          pageName={pageTitleFromPath(movePath)}
          movingPath={movePath}
          tree={tree}
          narrow={narrow}
          error={moveError}
          busy={moveBusy}
          onClearError={() => setMoveError(null)}
          onMove={handleMove}
          onCancel={handleCancelMove}
        />
      )}
      {narrow && nameEdit && (
        <NameDialog
          title={nameDialogTitle}
          initialValue={
            nameEdit.mode === "rename" ? nameEdit.currentName : ""
          }
          selectAll={nameEdit.mode === "rename"}
          error={nameError}
          busy={nameBusy}
          onClearError={() => setNameError(null)}
          onSubmit={handleSubmitNameEdit}
          onCancel={handleCancelNameEdit}
        />
      )}
      {secondDeviceDialogNode}
      {confirmState && confirmProps && (
        <ConfirmDialog
          title={confirmProps.title}
          body={confirmProps.body}
          details={confirmProps.details}
          muted={confirmProps.muted}
          confirmLabel={confirmProps.confirmLabel}
          secondaryAction={confirmProps.secondaryAction}
          error={confirmError}
          busy={confirmBusy}
          onConfirm={handleConfirmDialog}
          onCancel={handleCancelConfirm}
        />
      )}
      {conflictListOpen && (
        <ConflictListDialog
          conflicts={conflicts}
          narrow={narrow}
          onOpenConflict={handleOpenConflictFromList}
          onClose={() => setConflictListOpen(false)}
        />
      )}
      {syncLogOpen && (
        <SyncLogDialog
          entries={syncLog}
          narrow={narrow}
          onClose={() => setSyncLogOpen(false)}
        />
      )}
      {historyPath !== null && (
        <PageHistoryDialog
          pagePath={historyPath}
          pageTitle={pageTitleFromPath(historyPath)}
          account={account}
          narrow={narrow}
          loadSource={async () => {
            const cur = accountRef.current;
            if (!cur || (cur.mode !== "github" && cur.mode !== "google")) {
              throw new RemoteError(
                "other",
                "Connect Google Drive or GitHub to view page history.",
              );
            }
            if (cur.mode === "google") {
              let accessToken: string;
              try {
                accessToken = await getGoogleAccessToken(cur.email);
              } catch (err: unknown) {
                if (err instanceof GoogleAuthError) {
                  throw new RemoteError(
                    err.kind === "offline"
                      ? "offline"
                      : err.kind === "rate-limited"
                        ? "rate-limited"
                        : "auth",
                    err.message,
                  );
                }
                throw new RemoteError("other", "Couldn't load page history.");
              }
              const rootId = cur.rootFolderId;
              return createDriveHistorySource({
                client: new GoogleDriveClient(accessToken),
                rootFolderId: rootId,
                getFileId: async (repoPath) => {
                  const st = await driveSyncStoreRef.current!.load(rootId);
                  return st?.files[repoPath]?.fileId ?? null;
                },
              });
            }
            const token = await loadToken(accountKey(cur.owner, cur.repo));
            if (!token) {
              throw new RemoteError(
                "auth",
                "GitHub didn't accept the token. Update it in the account menu.",
              );
            }
            return new GitHubRemote({
              owner: cur.owner,
              repo: cur.repo,
              branch: cur.branch,
              token,
            });
          }}
          onCopyText={async (text) => {
            try {
              await copyText(text);
              showNoticeToast("Copied revision text.");
            } catch (err: unknown) {
              console.error("Failed to copy revision text:", err);
              showNoticeToast("Couldn't copy to the clipboard.");
            }
          }}
          onClose={() => setHistoryPath(null)}
        />
      )}
      {quitOverlay !== null && (
        <QuitOverlay
          mode={quitOverlay}
          busy={quitBusy}
          onRetrySave={handleRetryQuitSave}
          onQuitAnyway={handleQuitAnyway}
          onCancel={handleCancelQuitPrompt}
        />
      )}
      {switcherOpen && (
        <QuickSwitcher
          tree={tree}
          recent={deviceStateRef.current.places.map((p) => p.path)}
          currentPath={trashOpen ? null : openPath}
          pageIcons={pageIconsData.icons}
          narrow={narrow}
          onSelect={handleSwitcherSelect}
          onSearchText={handleSearchTextFromSwitcher}
          onClose={closeSwitcher}
        />
      )}
      {iconPickerState && (
        <IconPicker
          narrow={narrow}
          anchor={iconPickerState.anchor}
          currentIcon={getPageIcon(pageIconsData, iconPickerState.path)}
          onSelect={(icon) => {
            const target = iconPickerState.path;
            setIconPickerState(null);
            handleSetPageIcon(target, icon);
          }}
          onClose={() => setIconPickerState(null)}
        />
      )}
      {cheatSheetOpen && (
        <ShortcutCheatSheet
          platform={platform}
          byCommand={resolvedShortcuts.byCommand}
          problems={settingsProblems}
          onClose={() => setCheatSheetOpen(false)}
        />
      )}
      {folderDialogOpen && notesRoot !== null && (
        <NotesFolderDialog
          currentPath={notesRoot}
          busy={folderBusy}
          error={folderError}
          onChangeFolder={() => void handleChooseNotesFolder(notesRoot)}
          onClose={() => {
            setFolderDialogOpen(false);
            setFolderError(null);
          }}
        />
      )}
      {notionImportOpen && (
        <NotionImportDialog
          narrow={narrow}
          onPickZip={pickNotionZipFile}
          onRunImport={async (zipBytes, onProgress) => {
            const result = await importNotionZip({
              fs: notesFileSystem(),
              zipBytes,
              onProgress,
            });
            const nextTree = await storeRef.current!.listTree();
            setTree(nextTree);
            setTreeError(null);
            setExpanded((prev) => {
              const next = new Set(prev);
              next.add(result.rootPath);
              return next;
            });
            notifyStructuralChange();
            const firstPagePath = firstImportedPagePath(result, nextTree);
            return { result, firstPagePath };
          }}
          onOpenImported={(target) => {
            setNotionImportOpen(false);
            setTrashOpen(false);
            openPage(target);
          }}
          onClose={() => setNotionImportOpen(false)}
        />
      )}
      {canShare && shareDialogPath !== null && (
        <ShareDialog
          pageTitle={pageTitleFromPath(shareDialogPath)}
          personalUrl={
            effectiveWebUrl
              ? buildPersonalPageUrl(effectiveWebUrl, shareDialogPath)
              : ""
          }
          publicShare={getPublicShare(publicSharesData, shareDialogPath)}
          publicUrl={(() => {
            const rec = getPublicShare(publicSharesData, shareDialogPath);
            if (!rec || !effectiveWebUrl) return null;
            return buildPublicShareUrl(effectiveWebUrl, rec.id);
          })()}
          isDemo={account?.mode === "demo"}
          busy={shareBusy}
          busyAction={shareBusyAction}
          error={shareError}
          showWebUrlConfig={!isWebRuntime()}
          webUrl={effectiveWebUrl}
          onSaveWebUrl={handleSaveWebUrl}
          onCopyPersonalLink={() => void handleCopyWebLink(shareDialogPath)}
          onCopyPublicLink={() => {
            const rec = getPublicShare(publicSharesData, shareDialogPath);
            if (!rec || !effectiveWebUrl) return;
            void copyText(buildPublicShareUrl(effectiveWebUrl, rec.id)).then(
              () => showNoticeToast("Public link copied."),
              () => showNoticeToast("Couldn't copy to the clipboard."),
            );
          }}
          onMakePublic={() => void handleMakePublic()}
          onUpdatePublic={() => void handleUpdatePublic()}
          onTurnOffPublic={() => void handleTurnOffPublic()}
          onClose={() => {
            if (!shareBusy) {
              setShareDialogPath(null);
              setShareError(null);
            }
          }}
        />
      )}
      {toast && (
        <Toast
          message={toast.message}
          actionLabel={
            toast.actionLabel ?? (toast.itemId ? "Undo" : undefined)
          }
          onAction={
            toast.onAction ??
            (toast.itemId
              ? () => void handleRestore(toast.itemId!)
              : undefined)
          }
        />
      )}
      </div>
    </div>
  );
}
