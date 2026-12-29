export interface CurrentUser {
  id: string;
  display_name: string;
  photo_url: string | null;
  /** Whether to offer the personal hub. Presentation only: the API decides. */
  personal_hub_enabled?: boolean;
}
