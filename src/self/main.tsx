import React from "react";
import { createRoot } from "react-dom/client";
import "pretendard/dist/web/variable/pretendardvariable.css";
import "../styles.css";
import { Studio } from "./Studio";

createRoot(document.getElementById("root")!).render(<React.StrictMode><Studio /></React.StrictMode>);
