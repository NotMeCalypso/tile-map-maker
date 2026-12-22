import { state, t } from "./core.mjs";

export const TAB = "tile-map-maker";
export const sidebarHooks = { onOpen: null };

/**
 * Adds a "Tile Map Maker" tab to the right sidebar by cloning an existing tab button.
 * Returns false when the sidebar does not have the expected structure.
 */
export function mountSidebarTab() {
  if (!game.user.isGM) return false;
  const nav = document.querySelector("#sidebar-tabs") ?? document.querySelector("#sidebar nav.tabs");
  const buttons = nav ? [...nav.querySelectorAll("button[data-tab]")] : [];
  const sample = buttons.find(b => b.dataset.group === "primary") ?? buttons[0];
  const sibling = document.querySelector("#sidebar section.tab[data-tab]");
  if (!nav || !sample || !sibling) return false;

  if (!nav.querySelector(`[data-tab="${TAB}"]`)) {
    const button = sample.cloneNode(true);
    button.dataset.tab = TAB;
    button.dataset.group = sample.dataset.group ?? "primary";
    button.classList.remove("active");
    button.removeAttribute("aria-pressed");
    button.setAttribute("aria-label", t("Title"));
    button.dataset.tooltip = t("Title");
    const iconHost = [...button.classList].some(c => c.startsWith("fa-")) ? button : (button.querySelector("i") ?? button);
    [...iconHost.classList].filter(c => c.startsWith("fa-")).forEach(c => iconHost.classList.remove(c));
    iconHost.classList.add("fa-solid", "fa-border-all");
    button.addEventListener("click", ev => {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      sidebarHooks.onOpen?.();
    }, true);

    const group = [...nav.querySelectorAll(`button[data-tab][data-group="${button.dataset.group}"]`)].at(-1) ?? sample;
    const holder = group.parentElement && group.parentElement !== nav && group.parentElement.tagName === "LI" ? group.parentElement : null;
    if (holder) {
      const li = holder.cloneNode(false);
      li.append(button);
      holder.after(li);
    } else {
      group.after(button);
    }
  }

  if (!document.getElementById(TAB)) {
    const section = document.createElement("section");
    section.id = TAB;
    section.className = "tab sidebar-tab directory flexcol tmm-sidebar";
    section.dataset.tab = TAB;
    section.dataset.group = sample.dataset.group ?? "primary";
    sibling.parentElement.append(section);
  }

  if (!nav.dataset.tmmBound) {
    nav.dataset.tmmBound = "1";
    // Choosing any other tab hides this one.
    nav.addEventListener("click", ev => {
      const b = ev.target.closest?.("[data-tab]");
      if (b && b.dataset.tab !== TAB) setActive(false);
    });
  }
  if (state.app?.ready) attachControls();
  return true;
}

function attachControls() {
  const section = document.getElementById(TAB);
  const root = state.app?.controlsRoot;
  if (section && root && root.parentElement !== section) section.replaceChildren(root);
}

function setActive(on) {
  const group = document.getElementById(TAB)?.dataset.group ?? "primary";
  const els = document.querySelectorAll(`#sidebar [data-group="${group}"][data-tab]`);
  for (const el of els) el.classList.toggle("active", on && el.dataset.tab === TAB);
  if (!on) return;
  if (ui.sidebar?.tabGroups) ui.sidebar.tabGroups[group] = TAB;
}

/** Show the tile map controls in the sidebar. */
export function activateSidebarTab() {
  if (!mountSidebarTab()) return false;
  state.app.ensureBuilt();
  attachControls();
  ui.sidebar?.expand?.();
  setActive(true);
  return true;
}

/** Keep the tab and its content after the sidebar re-renders. */
export function restoreSidebarTab() {
  if (!mountSidebarTab()) return;
  attachControls();
  if (ui.sidebar?.tabGroups?.primary === TAB) setActive(true);
}
