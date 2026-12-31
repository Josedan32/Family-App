"use client";

import { createContext, createElement, useContext } from "react";

import { CATEGORY_ICONS } from "./categoryIcons";

import {
  IconAirplane,
  IconBank,
  IconBriefcase,
  IconCar,
  IconChartLineUp,
  IconDrop,
  IconDumbbell,
  IconFirstAid,
  IconForkKnife,
  IconGift,
  IconGraduationCap,
  IconHandHeart,
  IconHandshake,
  IconHouseLine,
  IconKey,
  IconPiggyBank,
  IconPlug,
  IconPopcorn,
  IconShirt,
  IconTag,
  IconWifi,
  type IconComponent,
} from "./Icons";

/** Lowercase and without accents, as `plain` leaves a name. */
const BY_NAME = new Map<string, IconComponent>([
  ["comida", IconForkKnife],
  ["transporte", IconCar],
  ["servicios", IconPlug],
  ["internet", IconWifi],
  ["arriendo", IconKey],
  ["casa", IconHouseLine],
  ["salud", IconFirstAid],
  ["entretenimiento", IconPopcorn],
  ["educacion", IconGraduationCap],
  ["ropa", IconShirt],
  ["aseo personal", IconDrop],
  ["gym", IconDumbbell],
  ["viaje", IconAirplane],
  ["regalo", IconGift],
  ["regalos", IconGift],
  ["banco", IconBank],
  ["inversion", IconChartLineUp],
  ["trabajo", IconBriefcase],
  ["salario", IconBriefcase],
  ["negocio", IconBriefcase],
  ["aporte al hogar", IconHandHeart],
  ["ahorro familiar", IconPiggyBank],
  ["retiro de ahorro", IconPiggyBank],
  ["deudas - prestamos", IconHandshake],
  ["prestamo familiar", IconHandshake],
]);

function plain(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim()
    .toLowerCase();
}

const BY_SLUG = new Map(CATEGORY_ICONS.map(({ slug, Icon }) => [slug, Icon]));

/** The icon each category was given, looked up by its id and by its name. */
export const ChosenIcons = createContext<ReadonlyMap<string, string>>(new Map());

export function categoryKey(name: string): string {
  return `name:${plain(name)}`;
}

/**
 * The one the category was given; failing that, one that suits its name.
 * Budgets and movements carry no icon of their own, hence the context.
 */
export function CategoryIcon({
  name,
  id,
  className,
}: {
  name: string;
  id?: string | null;
  className?: string;
}) {
  const chosen = useContext(ChosenIcons);
  const slug = (id ? chosen.get(id) : undefined) ?? chosen.get(categoryKey(name));
  const Icon = BY_SLUG.get(slug ?? "") ?? BY_NAME.get(plain(name)) ?? IconTag;
  return createElement(Icon, { className });
}
