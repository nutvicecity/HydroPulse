/* Log in by Toe — สลับธีมสว่าง/มืด (โหลดใน <head> เพื่อไม่ให้จอกะพริบ) */
(() => {
  const KEY = "lit-theme", root = document.documentElement;
  const get = () => { try { return localStorage.getItem(KEY); } catch (e) { return null; } };
  const set = v => { try { localStorage.setItem(KEY, v); } catch (e) { /* ใช้ไม่ได้ก็ข้าม */ } };
  const saved = get();
  if (saved === "light" || saved === "dark") root.dataset.theme = saved;
  const effective = () => root.dataset.theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");

  addEventListener("DOMContentLoaded", () => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "theme-toggle";
    const paint = () => {
      const dark = effective() === "dark";
      b.textContent = dark ? "☀️" : "🌙";
      const label = dark ? "เปลี่ยนเป็นธีมสว่าง" : "เปลี่ยนเป็นธีมมืด";
      b.title = label; b.setAttribute("aria-label", label);
    };
    b.addEventListener("click", () => { const next = effective() === "dark" ? "light" : "dark"; root.dataset.theme = next; set(next); paint(); });
    paint(); document.body.appendChild(b);
  });
})();
