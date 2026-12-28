import React from "react";
import ReactDOM from "react-dom/client";
import { init, miniApp, retrieveRawInitData } from "@tma.js/sdk-react";
import App from "./App";
import "./index.css";

let telegramInitData: string | undefined;
let telegramSdkError = false;

try {
  telegramInitData = retrieveRawInitData();

  if (telegramInitData) {
    init();
    miniApp.ready();
  }
} catch {
  telegramSdkError = Boolean(telegramInitData);
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App
      telegramInitData={telegramInitData}
      telegramSdkError={telegramSdkError}
    />
  </React.StrictMode>
);
