/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_FIREBASE_API_KEY?: string;
  readonly VITE_FIREBASE_AUTH_DOMAIN?: string;
  readonly VITE_FIREBASE_PROJECT_ID?: string;
  readonly VITE_FIREBASE_STORAGE_BUCKET?: string;
  readonly VITE_FIREBASE_MESSAGING_SENDER_ID?: string;
  readonly VITE_FIREBASE_APP_ID?: string;
  readonly VITE_DATA_GOV_API_KEY?: string;
  readonly VITE_PLANTNET_API_KEY?: string;
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_OPENCODE_MODEL?: string;
  /** Kisaan Bazaar gateway base URL (docs/MARKETPLACE_API.md). Empty = built-in demo marketplace. */
  readonly VITE_MARKET_API_URL?: string;
}
