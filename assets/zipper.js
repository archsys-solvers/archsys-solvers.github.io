/*
 * zipper.js - Vanilla ES module bridge mounting FabricKit Zipper on archsys-solvers.github.io.
 */
import { Zipper } from "./zipper-engine.js?v=2";

const instances = new WeakMap();

function mount(root, options = {}) {
  if (!root) return null;
  const prev = instances.get(root);
  if (prev) prev.destroy();
  const instance = new Zipper(root, options);
  instances.set(root, instance);
  return instance;
}

function destroy(root) {
  const instance = instances.get(root);
  if (instance) {
    instance.destroy();
    instances.delete(root);
  }
}

function hydrate(container = document) {
  for (const root of container.querySelectorAll(".zip[data-zipper-auto]")) {
    if (instances.has(root)) continue;
    const open = root.hasAttribute("data-open");
    const z = mount(root, {
      open,
      sound: true,
      haptics: true,
      onOpenChange(isOpen) {
        root.dispatchEvent(new CustomEvent("zipper:change", { detail: { open: isOpen }, bubbles: true }));
      }
    });
    const closeBtn = root.querySelector("[data-zipper-close]");
    if (closeBtn && !closeBtn.dataset.zipBound) {
      closeBtn.dataset.zipBound = "1";
      closeBtn.addEventListener("click", () => {
        z?.wakeAudio();
        z?.close();
      });
    }
  }
}

window.FabricZipper = { Zipper, mount, destroy, hydrate };
hydrate();
window.dispatchEvent(new CustomEvent("fabric:zipper-ready"));
