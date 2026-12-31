import { createContext, useContext } from "react";

/** Whose sessions they are on this device. Empty outside the app's own pages. */
export const GymUser = createContext("");
export const useGymUser = () => useContext(GymUser);
