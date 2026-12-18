import { expect, type Page } from "@playwright/test";

/** The menu sheet, opened from the masthead. */
export async function openMenu(page: Page) {
  await page.getByRole("button", { name: "Open menu" }).click();
  const menu = page.getByRole("dialog", { name: "Kitchen notebook" });
  await expect(menu).toBeVisible();
  return menu;
}

const MENU_LABELS: Record<string, string> = { Library: "Recipe library" };

/** Goes to a page through the menu, the way a person does. */
export async function goTo(page: Page, label: string) {
  const menu = await openMenu(page);
  await menu.getByRole("link", { name: MENU_LABELS[label] ?? label, exact: true }).click();
  await expect(menu).toBeHidden();
}

export async function logOut(page: Page) {
  const menu = await openMenu(page);
  await menu.getByRole("button", { name: "Log out" }).click();
}
