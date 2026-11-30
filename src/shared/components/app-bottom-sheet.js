import { createModalOverlay } from "./modal.js";
import { createElement } from "../utils/dom.js";

export function createAppBottomSheet({
  title, content, footerButton, onClose, area, closeAction, closeText, ariaLabel = title, className,
}) {
  const close = () => {
    overlay.remove();
    onClose?.();
  };
  const overlay = createModalOverlay({
    className: "app-bottom-sheet-overlay",
    dataset: { area },
  }, { onEscape: close });
  const sheet = createElement("div", {
    className: className ? `app-bottom-sheet ${className}` : "app-bottom-sheet",
    ariaLabel,
  });
  const header = createElement("header", { className: "app-bottom-sheet__header" });
  const closeButton = createElement("button", {
    className: closeText ? "button button--secondary" : "button button--icon",
    type: "button",
    textContent: closeText,
    ariaLabel: closeText || `${title} 닫기`,
    dataset: { action: closeAction },
  });
  if (!closeText) {
    closeButton.append(createElement("img", {
      className: "button__icon", src: "../assets/iconClose.svg", alt: "",
    }));
  }
  closeButton.addEventListener("click", close);
  header.append(closeButton, createElement("h2", { className: "app-bottom-sheet__title", textContent: title }));
  sheet.append(header, content);
  if (footerButton) {
    sheet.append(createElement("footer", { className: "modal-footer-actions", childNodes: [footerButton] }));
  }
  overlay.append(sheet);
  return { overlay, close };
}
