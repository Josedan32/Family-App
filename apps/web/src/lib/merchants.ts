/** Recognizes well-known brands in what a member wrote about a movement. */

import { BRAND_PATHS } from "./brandPaths";

export interface Merchant {
  id: string;
  label: string;
  /** The brand's own color, behind its mark. */
  color: string;
  /** A 24×24 logo. Without one, the badge shows the initial. */
  path?: string;
  /** Usually charged every month. */
  subscription: boolean;
}

type Entry = [words: string[], id: string, label: string, color: string, subscription?: boolean];

/** First match wins, so "uber eats" goes before "uber". "^" is for a word that
 * also means something else: only at the beginning is it the brand. */
const KNOWN: Entry[] = [
  [["netflix"], "netflix", "Netflix", "#E50914", true],
  [["spotify"], "spotify", "Spotify", "#1DB954", true],
  [["icloud"], "icloud", "iCloud", "#3693F3", true],
  [["apple"], "apple", "Apple", "#000000", true],
  [["youtube"], "youtube", "YouTube", "#FF0000", true],
  [["google"], "google", "Google", "#4285F4", true],
  [["disney", "disney plus"], "disney", "Disney+", "#113CCF", true],
  [["prime video"], "primevideo", "Prime Video", "#1A98FF", true],
  [["amazon"], "amazon", "Amazon", "#FF9900"],
  [["hbo", "hbo max"], "hbo", "HBO Max", "#000000", true],
  [["crunchyroll"], "crunchyroll", "Crunchyroll", "#FF5E00", true],
  [["claude", "anthropic"], "claude", "Claude", "#D97757", true],
  [["openai", "chatgpt"], "openai", "OpenAI", "#10A37F", true],
  [["figma"], "figma", "Figma", "#F24E1E", true],
  [["adobe"], "adobe", "Adobe", "#FA0F00", true],
  [["canva"], "canva", "Canva", "#00C4CC", true],
  [["notion"], "notion", "Notion", "#000000", true],
  [["github"], "github", "GitHub", "#181717", true],
  [["dropbox"], "dropbox", "Dropbox", "#0061FF", true],
  [["playstation", "psn"], "playstation", "PlayStation", "#0070D1"],
  [["xbox"], "xbox", "Xbox", "#107C10", true],
  [["steam"], "steam", "Steam", "#171A21"],
  [["bodytech"], "bodytech", "Bodytech", "#E4002B", true],
  [["uber eats", "ubereats"], "ubereats", "Uber Eats", "#06C167"],
  [["uber"], "uber", "Uber", "#000000"],
  [["didi"], "didi", "DiDi", "#FF7D41"],
  [["rappi"], "rappi", "Rappi", "#FF441F"],
  [["nu", "nubank"], "nu", "Nu", "#820AD1"],
  [["nequi"], "nequi", "Nequi", "#200020"],
  [["addi"], "addi", "Addi", "#0B1F3A"],
  [["mercado pago", "mercadopago", "mercado libre"], "mercadopago", "Mercado Pago", "#00B1EA"],
  [["^claro", "plan claro", "factura claro", "recibo claro", "internet claro"], "claro", "Claro", "#DA291C", true],
  [["movistar"], "movistar", "Movistar", "#019DF4", true],
  [["tigo"], "tigo", "Tigo", "#00377B", true],
];

const PATHS: Record<string, string> = { ...BRAND_PATHS, nu: BRAND_PATHS.nubank };

/** Lowercase words without accents, fenced by spaces so only whole ones match. */
function words(text: string): string {
  const plain = text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  return ` ${plain.split(/[^a-z0-9]+/).filter(Boolean).join(" ")} `;
}

export function resolveMerchantIcon(description: string | null | undefined): Merchant | null {
  if (!description) return null;
  const said = words(description);
  const found = KNOWN.find(([names]) => 
    names.some((name) =>
      name.startsWith("^") ? said.startsWith(` ${name.slice(1)} `) : said.includes(` ${name} `),
    ),
  );
  if (!found) return null;
  const [, id, label, color, subscription = false] = found;
  return { id, label, color, path: PATHS[id], subscription };
}
