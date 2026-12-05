import React from "react";
import ReactDOM from "react-dom/client";
import "./ui/theme.css";
import App from "./ui/App";
import { CaptureWindow } from "./ui/CaptureWindow";

const isCaptureWindow =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("window") === "capture";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {isCaptureWindow ? <CaptureWindow /> : <App />}
  </React.StrictMode>,
);
