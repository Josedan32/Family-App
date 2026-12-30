import { createElement } from "react";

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

/** By name, because movements and budgets come without the category's icon. */
export function CategoryIcon({ name, className }: { name: string; className?: string }) {
  return createElement(BY_NAME.get(plain(name)) ?? IconTag, { className });
}
