export const INVITE_CODE_LENGTH = 8;

/** What the code field holds, whether typed, pasted or read from a shared link. */
export function toInviteCode(text: string | null): string {
  return (text ?? "").trim().toUpperCase().slice(0, INVITE_CODE_LENGTH);
}
