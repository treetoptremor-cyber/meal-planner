/** Takes the page to its top. The notebook's left page scrolls on its own, not the window. */
export function pageToTop() {
  const page = document.getElementById("main");
  if (page) page.scrollTo({ top: 0 });
  else window.scrollTo({ top: 0 });
}
