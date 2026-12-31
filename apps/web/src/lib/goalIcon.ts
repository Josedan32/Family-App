import {
  IconAirplane,
  IconBicycle,
  IconBriefcase,
  IconCar,
  IconDeviceMobile,
  IconFirstAid,
  IconGameController,
  IconGift,
  IconGraduationCap,
  IconHeart,
  IconHouseLine,
  IconLaptop,
  IconPawPrint,
  IconPiggyBank,
  IconTelevision,
  type IconComponent,
} from "@/components/ui/Icons";

/** Words a member is likely to name a goal with, without accents. */
const GOALS: [RegExp, IconComponent][] = [
  [/\b(viaje|vacaciones|vuelo|paseo)/, IconAirplane],
  [/\b(carro|auto|vehiculo|moto)/, IconCar],
  [/\b(bici)/, IconBicycle],
  [/\b(casa|apartamento|apto|vivienda|arriendo|muebles)/, IconHouseLine],
  [/\b(computador|portatil|laptop|macbook|pc\b)/, IconLaptop],
  [/\b(oficina|negocio|emprendimiento)/, IconBriefcase],
  [/\b(celular|telefono|iphone)/, IconDeviceMobile],
  [/\b(televisor|tv)\b/, IconTelevision],
  [/\b(consola|play|xbox|nintendo)/, IconGameController],
  [/\b(estudio|universidad|curso|maestria|colegio)/, IconGraduationCap],
  [/\b(emergencia|salud|cirugia|medico)/, IconFirstAid],
  [/\b(boda|matrimonio|aniversario)/, IconHeart],
  [/\b(regalo|navidad|cumpleanos)/, IconGift],
  [/\b(mascota|perro|gato)/, IconPawPrint],
];

/** What a goal is for, told by its name; a piggy bank when it does not say. */
export function goalIcon(name: string): IconComponent {
  const plain = name.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  return GOALS.find(([words]) => words.test(plain))?.[1] ?? IconPiggyBank;
}
