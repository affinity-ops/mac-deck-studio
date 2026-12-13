"use strict";

(function initMacDeckSite() {
  // 1. Safe clipboard copy buttons (textContent only)
  const copyButtons = document.querySelectorAll("[data-copy-target]");
  for (const btn of copyButtons) {
    btn.addEventListener("click", async () => {
      const targetId = btn.getAttribute("data-copy-target");
      if (!targetId) return;
      const targetEl = document.getElementById(targetId);
      if (!targetEl) return;
      const text = (targetEl.textContent || "").trim();
      if (!text || !navigator.clipboard) return;
      try {
        await navigator.clipboard.writeText(text);
        const originalLabel = btn.getAttribute("data-label") || "Copy";
        btn.textContent = "Copied!";
        btn.classList.add("copied");
        window.setTimeout(() => {
          btn.textContent = originalLabel;
          btn.classList.remove("copied");
        }, 1800);
      } catch {
        btn.textContent = "Select & Copy";
      }
    });
  }

  // 2. Screenshot gallery tabs
  const tabButtons = document.querySelectorAll("[data-shot-tab]");
  const shotPanels = document.querySelectorAll("[data-shot-panel]");
  for (const btn of tabButtons) {
    btn.addEventListener("click", () => {
      const chosen = btn.getAttribute("data-shot-tab");
      if (!chosen) return;
      for (const b of tabButtons) {
        const isMatch = b.getAttribute("data-shot-tab") === chosen;
        b.classList.toggle("active", isMatch);
        b.setAttribute("aria-selected", isMatch ? "true" : "false");
      }
      for (const panel of shotPanels) {
        const isMatch = panel.getAttribute("data-shot-panel") === chosen;
        if (isMatch) {
          panel.removeAttribute("hidden");
        } else {
          panel.setAttribute("hidden", "");
        }
      }
    });
  }

  // 3. 24-Pack Catalog category filter
  const filterButtons = document.querySelectorAll("[data-pack-filter]");
  const packCards = document.querySelectorAll("[data-pack-group]");
  for (const btn of filterButtons) {
    btn.addEventListener("click", () => {
      const group = btn.getAttribute("data-pack-filter") || "all";
      for (const b of filterButtons) {
        b.classList.toggle("active", b === btn);
      }
      for (const card of packCards) {
        const cardGroup = card.getAttribute("data-pack-group") || "";
        if (group === "all" || cardGroup === group) {
          card.removeAttribute("hidden");
        } else {
          card.setAttribute("hidden", "");
        }
      }
    });
  }
})();
