// Product picture: the seller's own photo, else a real photo of the crop
// (Wikipedia's lead image for it, cached on the device), else a plain leaf.
import { useEffect, useState } from "react";
import { cx } from "../components/ui";
import type { Listing } from "./types";

/** Wikipedia article for crops whose listing name isn't the article title. */
const ARTICLE: Record<string, string> = {
  Wheat: "Wheat", Paddy: "Rice", Rice: "Rice", Maize: "Maize", Soybean: "Soybean", Cotton: "Cotton", Chickpea: "Chickpea", Gram: "Chickpea",
  Mustard: "Mustard_seed", "Pigeon pea": "Pigeon_pea", Tur: "Pigeon_pea", Moong: "Mung_bean", Groundnut: "Peanut", Sugarcane: "Sugarcane",
  Tomato: "Tomato", Onion: "Onion", Potato: "Potato", "Pearl millet": "Pearl_millet", Bajra: "Pearl_millet", Sorghum: "Sorghum", Jowar: "Sorghum",
  Chilli: "Chili_pepper", Brinjal: "Eggplant", Okra: "Okra", Garlic: "Garlic", Ginger: "Ginger", Turmeric: "Turmeric", Ghee: "Ghee", Milk: "Milk",
  Cauliflower: "Cauliflower", Cabbage: "Cabbage", "Green pea": "Pea", Coriander: "Coriander", Cumin: "Cumin", "Bottle gourd": "Calabash", Watermelon: "Watermelon",
};
const KEY = "kisaansathi:crop-photos";
const pending = new Map<string, Promise<string>>();

function cache(): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(KEY) ?? "{}"); } catch { return {}; }
}

function cropPhoto(crop: string) {
  const known = cache()[crop];
  if (known !== undefined) return Promise.resolve(known);
  if (!pending.has(crop)) {
    const title = ARTICLE[crop] ?? crop.replace(/\s+/g, "_");
    pending.set(crop, fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`)
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { thumbnail?: { source: string } } | null) => {
        const url = data?.thumbnail?.source ?? "";
        try { localStorage.setItem(KEY, JSON.stringify({ ...cache(), [crop]: url })); } catch { /* storage full or blocked */ }
        return url;
      })
      .catch(() => ""));
  }
  return pending.get(crop)!;
}

export function CropImage({ listing, className }: { listing: Pick<Listing, "photoUrls" | "crop" | "name">; className?: string }) {
  const own = listing.photoUrls[0];
  const crop = listing.crop ?? listing.name.split(/[\s(]/)[0];
  const [fallback, setFallback] = useState(() => cache()[crop] ?? "");
  useEffect(() => {
    if (own) return;
    let live = true;
    cropPhoto(crop).then((url) => live && setFallback(url));
    return () => { live = false; };
  }, [own, crop]);
  const src = own || fallback;
  return src ? (
    <img src={src} alt="" loading="lazy" className={cx("object-cover", className)} onError={() => setFallback("")} />
  ) : (
    <span className={cx("flex items-center justify-center bg-leaf-soft text-leaf", className)} aria-hidden>
      <svg viewBox="0 0 24 24" className="h-1/2 w-1/2" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M5 19c0-8 5-13 14-14-1 9-6 14-14 14Z" /><path d="M5 19 13 11" /></svg>
    </span>
  );
}
