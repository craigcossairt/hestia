// Apply the last chosen display mode before the reader paints.
try {
  const look = JSON.parse(localStorage.getItem("hestia:appearance") || "{}");
  document.documentElement.dataset.theme = look.theme || "system";
  document.documentElement.dataset.accent = look.accent || "dusk";
} catch {
  /* CSS follows the system. */
}
