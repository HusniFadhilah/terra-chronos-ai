"use client";
import { createContext, useContext } from "react";
export type Lang = "id" | "en";
export const LangCtx = createContext<Lang>("id");
export const useT = () => {
  const l = useContext(LangCtx);
  return (id: string, en: string) => (l === "id" ? id : en);
};
export const cname = (l: Lang, c: { en: string; id_: string }) => (l === "id" ? c.id_ : c.en);
