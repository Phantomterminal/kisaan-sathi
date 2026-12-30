import { Capacitor } from "@capacitor/core";

/**
 * Saves a text file: a normal download in the browser; in the Android app
 * (where WebView ignores download links) it opens the share sheet so the
 * farmer can save it or send it to Calendar, Drive or WhatsApp.
 */
export async function saveTextFile(name: string, content: string, mime: string) {
  if (Capacitor.isNativePlatform()) {
    const [{ Filesystem, Directory, Encoding }, { Share }] = await Promise.all([import("@capacitor/filesystem"), import("@capacitor/share")]);
    const { uri } = await Filesystem.writeFile({ path: name, data: content, directory: Directory.Cache, encoding: Encoding.UTF8 });
    try {
      await Share.share({ title: name, files: [uri], dialogTitle: "Save or send" });
    } catch {
      // The farmer closed the share sheet.
    }
    return;
  }
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
