let _modalQueue = Promise.resolve();

function openModalOnce(message, type = "confirm", confirmClass = "btn-primary") {
  return new Promise((resolve) => {
    const modal = document.getElementById("customModal");
    const msgEl = document.getElementById("customModalMessage");
    const inputEl = document.getElementById("customModalInput");
    const btnOk = document.getElementById("customModalOk");
    const btnCancel = document.getElementById("customModalCancel");
    const modalContent = modal?.querySelector?.(".modal-content") || null;

    if (!modal || !msgEl || !inputEl || !btnOk || !btnCancel) {
      resolve(type === "prompt" ? null : type === "alert" ? true : false);
      return;
    }

    const msgStr = String(message ?? "");
    const previousFocus = document.activeElement || null;
    const shouldWide =
      type === "custom" ||
      msgStr.includes("max-width: 720px") ||
      msgStr.includes("<pre");
    if (modalContent) {
      modalContent.classList.toggle("modal-wide", shouldWide);
    }

    msgEl.innerHTML = msgStr;
    if (typeof window !== "undefined" && window.lucide) window.lucide.createIcons();
    btnOk.className = confirmClass;
    inputEl.value = "";

    const getFocusableElements = () => {
      if (!modalContent || typeof modalContent.querySelectorAll !== "function") {
        return [];
      }
      const candidates = [
        ...modalContent.querySelectorAll(
          'button, input, select, textarea, [href], [tabindex]:not([tabindex="-1"])',
        ),
      ];
      return candidates.filter((el) => {
        if (!el || el.disabled) return false;
        if (el.style?.display === "none") return false;
        return true;
      });
    };

    const dismissResult = () =>
      type === "prompt" ? null : type === "alert" ? true : type === "custom" ? "back" : false;

    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        cleanup();
        resolve(dismissResult());
      } else if (e.key === "Tab") {
        const focusable = getFocusableElements();
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === first || !focusable.includes(document.activeElement)) {
            e.preventDefault();
            last?.focus?.();
          }
        } else if (document.activeElement === last || !focusable.includes(document.activeElement)) {
          e.preventDefault();
          first?.focus?.();
        }
      } else if (e.key === "Enter") {
        if (type === "prompt" && document.activeElement === inputEl) {
          e.preventDefault();
          cleanup();
          resolve(inputEl.value);
        } else if (
          (type === "alert" || type === "confirm") &&
          document.activeElement?.tagName !== "BUTTON"
        ) {
          e.preventDefault();
          cleanup();
          resolve(true);
        }
      }
    };

    const cleanup = () => {
      modal.classList.remove("show");
      modal.setAttribute?.("aria-hidden", "true");
      if (modalContent) modalContent.classList.remove("modal-wide");
      btnOk.onclick = null;
      btnCancel.onclick = null;
      modal.onclick = null;
      document.removeEventListener("keydown", onKeyDown);
      if (previousFocus && typeof previousFocus.focus === "function") {
        previousFocus.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    modal.onclick = (e) => {
      if (e.target === modal) {
        cleanup();
        resolve(dismissResult());
      }
    };

    if (type === "prompt") {
      inputEl.style.display = "block";
      btnOk.style.display = "block";
      btnCancel.style.display = "block";
      setTimeout(() => inputEl.focus(), 100);
    } else if (type === "alert") {
      inputEl.style.display = "none";
      btnOk.style.display = "block";
      btnCancel.style.display = "none";
    } else if (type === "custom") {
      inputEl.style.display = "none";
      btnOk.style.display = "none";
      btnCancel.style.display = "none";
      setTimeout(() => {
        const maleBtn = document.getElementById("modalSelectMale");
        const femaleBtn = document.getElementById("modalSelectFemale");
        if (maleBtn) {
          maleBtn.onclick = () => {
            cleanup();
            resolve("male");
          };
        }
        if (femaleBtn) {
          femaleBtn.onclick = () => {
            cleanup();
            resolve("female");
          };
        }

        const cards = document.querySelectorAll(".save-slot-card");
        cards.forEach((card) => {
          card.onclick = (e) => {
            if (
              e.target.classList.contains("delete-save-btn") ||
              e.target.classList.contains("select-save-btn") ||
              e.target.classList.contains("export-save-btn")
            ) {
              return;
            }
            cleanup();
            resolve(`load:${card.dataset.id}`);
          };
        });

        const selectBtns = document.querySelectorAll(".select-save-btn");
        selectBtns.forEach((btn) => {
          btn.onclick = () => {
            cleanup();
            resolve(`load:${btn.dataset.id}`);
          };
        });

        const exportBtns = document.querySelectorAll(".export-save-btn");
        exportBtns.forEach((btn) => {
          btn.onclick = (e) => {
            e.stopPropagation();
            cleanup();
            resolve(`export:${btn.dataset.id}`);
          };
        });

        const delBtns = document.querySelectorAll(".delete-save-btn");
        delBtns.forEach((btn) => {
          btn.onclick = (e) => {
            e.stopPropagation();
            cleanup();
            resolve(`delete:${btn.dataset.id}`);
          };
        });

        const importBackupBtn = document.getElementById("importSaveBackupBtn");
        if (importBackupBtn) {
          importBackupBtn.onclick = () => {
            cleanup();
            resolve("import_backup");
          };
        }

        const exportFullBtn = document.getElementById("exportFullBackupBtn");
        if (exportFullBtn) {
          exportFullBtn.onclick = () => {
            cleanup();
            resolve("export_full_backup");
          };
        }

        const resetAllBtn = document.getElementById("resetAllDataBtn");
        if (resetAllBtn) {
          resetAllBtn.onclick = () => {
            cleanup();
            resolve("confirm_reset");
          };
        }

        const editSquadsBtn = document.getElementById("editSquadsBtn");
        if (editSquadsBtn) {
          editSquadsBtn.onclick = () => {
            cleanup();
            resolve("edit_squads");
          };
        }

        const syncSaveClubsBtn = document.getElementById("syncSaveClubsBtn");
        if (syncSaveClubsBtn) {
          syncSaveClubsBtn.onclick = () => {
            cleanup();
            resolve("sync_save_clubs");
          };
        }

        const viewLogsBtn = document.getElementById("viewLogsBtn");
        if (viewLogsBtn) {
          viewLogsBtn.onclick = () => {
            cleanup();
            resolve("view_logs");
          };
        }

        const copyLogsBtn = document.getElementById("copyLogsBtn");
        if (copyLogsBtn) {
          copyLogsBtn.onclick = async () => {
            const team = document.getElementById("dashTeamName")?.innerText || "--";
            const formation = document.getElementById("formationSelect")?.value || "--";
            const text = window.AppLogger?.formatLogsText({ team, formation }) || "";
            try {
              if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(text);
                copyLogsBtn.innerText = "COPIADO!";
                setTimeout(() => {
                  copyLogsBtn.innerText = "COPIAR";
                }, 1500);
              } else {
                copyLogsBtn.innerText = "SEM CLIPBOARD";
              }
            } catch {
              copyLogsBtn.innerText = "SEM CLIPBOARD";
            }
          };
        }

        const downloadLogsBtn = document.getElementById("downloadLogsBtn");
        if (downloadLogsBtn) {
          downloadLogsBtn.onclick = () => {
            const team = document.getElementById("dashTeamName")?.innerText || "--";
            const formation = document.getElementById("formationSelect")?.value || "--";
            window.AppLogger?.downloadLogsFile({ team, formation });
          };
        }

        const clearLogsBtn = document.getElementById("clearLogsBtn");
        if (clearLogsBtn) {
          clearLogsBtn.onclick = () => {
            window.AppLogger?.clearLogs();
            cleanup();
            resolve("cleared_logs");
          };
        }

        const modalBackBtn = document.getElementById("modalBackBtn");
        if (modalBackBtn) {
          modalBackBtn.onclick = () => {
            cleanup();
            resolve("back");
          };
        }

        const firstFocusable = getFocusableElements()[0];
        firstFocusable?.focus?.();
      }, 10);
    } else {
      inputEl.style.display = "none";
      btnOk.style.display = "block";
      btnCancel.style.display = "block";
    }

    btnOk.onclick = () => {
      cleanup();
      resolve(type === "prompt" ? inputEl.value : true);
    };
    btnCancel.onclick = () => {
      cleanup();
      resolve(type === "prompt" ? null : false);
    };
    modal.setAttribute?.("aria-hidden", "false");
    modal.classList.add("show");
    if (type === "alert" || type === "confirm") {
      setTimeout(() => btnOk?.focus?.(), 20);
    }
  });
}

export function showCustomModal(
  message,
  type = "confirm",
  confirmClass = "btn-primary",
) {
  const next = _modalQueue.then(() => openModalOnce(message, type, confirmClass));
  _modalQueue = next.catch(() => {});
  return next;
}
