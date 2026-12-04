import { createContext, useContext } from "react";

export const PopupContext = createContext(null);
const NOOP = { popups: [], openPopup: () => {}, closePopup: () => {}, reload: () => {}, loading: false };

/** Open or list the popups made in Admin → Popups. Safe to call outside the provider. */
export const usePopups = () => useContext(PopupContext) || NOOP;
