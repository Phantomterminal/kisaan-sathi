// Applies the saved theme before React loads, so the page never flashes the wrong colours.
try {
  var stored = JSON.parse(localStorage.getItem("kisaansathi:settings") || "{}");
  if (stored.theme) document.documentElement.dataset.theme = stored.theme;
} catch (error) {}
