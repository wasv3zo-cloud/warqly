"use client";
/** Desktop app version in the footer, so users can tell which release they run. */
import { useEffect, useState } from "react";

export function AppVersion() {
  const [version, setVersion] = useState("");
  useEffect(() => setVersion(window.waraqa?.version ?? ""), []);
  return version ? <span dir="ltr">v{version}</span> : null;
}
