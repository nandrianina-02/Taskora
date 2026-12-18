"use client";

import { Button, Spinner, toast } from "@taskora/ui";
import { FILE_RULES, type FilePurpose } from "@taskora/shared";
import { FileText, Paperclip, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { api } from "@/lib/api";
import { useErrorText } from "@/lib/hooks";

export interface UploadedFile {
  id: string;
  name: string;
  mime: string;
  size: number;
}

// « payment » : preuve d'un virement manuel, déposée par l'équipe (CDC 10.5).
const ENDPOINTS: Partial<Record<FilePurpose, string>> = { proof: "/offers/proofs", support: "/support/files", avatar: "/users/me/avatar", payment: "/admin/withdrawals/files" };


/**
 * Pièces jointes envoyées une à une dès leur choix : le formulaire ne transmet
 * ensuite que leurs identifiants. Type et taille sont vérifiés avant l'envoi,
 * avec les mêmes règles que l'API, qui les revérifie.
 */
export function Uploads({ purpose, files, onChange, max = 5, label, hint }: { purpose: "proof" | "support" | "payment"; files: UploadedFile[]; onChange: (files: UploadedFile[]) => void; max?: number; label: string; hint?: string }) {
  const t = useTranslations("member.uploads");
  const errorText = useErrorText();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const rule = FILE_RULES[purpose];
  const size = (bytes: number) => (bytes >= 1024 * 1024 ? t("mb", { value: (bytes / 1024 / 1024).toFixed(1) }) : t("kb", { value: Math.max(1, Math.round(bytes / 1024)) }));

  const add = async (list: FileList | null) => {
    if (!list?.length) return;
    let next = [...files];
    setBusy(true);
    try {
      for (const file of [...list].slice(0, max - files.length)) {
        if (!(rule.mimes as readonly string[]).includes(file.type)) {
          toast.error(t("type", { name: file.name }));
          continue;
        }
        if (file.size > rule.maxBytes) {
          toast.error(t("size", { name: file.name, max: size(rule.maxBytes) }));
          continue;
        }
        const form = new FormData();
        form.append("file", file);
        try {
          const stored = await api<UploadedFile>(ENDPOINTS[purpose]!, { form });
          next = [...next, stored];
          onChange(next);
        } catch (error) {
          toast.error(errorText(error));
        }
      }
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  return (
    <div>
      <p className="text-sm font-medium text-ink">{label}</p>
      {hint ? <p className="mt-0.5 text-xs text-muted">{hint}</p> : null}
      {files.length ? (
        <ul className="mt-2 border-t border-line">
          {files.map((file) => (
            <li key={file.id} className="animate-fade flex items-center gap-3 border-b border-line py-2 text-sm">
              <FileText className="size-4 shrink-0 text-muted" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-ink">{file.name}</span>
              <span className="tabular text-xs text-muted">{size(file.size)}</span>
              <button type="button" onClick={() => onChange(files.filter((item) => item.id !== file.id))} className="rounded-sm p-1 text-muted hover:bg-surface hover:text-ink" aria-label={t("remove", { name: file.name })}>
                <X className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {files.length < max ? (
        <>
          <input ref={input} type="file" className="sr-only" tabIndex={-1} accept={rule.mimes.join(",")} multiple={max - files.length > 1} onChange={(event) => void add(event.target.files)} />
          <Button type="button" variant="secondary" size="sm" className="mt-2" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? <Spinner /> : <Paperclip />}
            {busy ? t("uploading") : t("attach")}
          </Button>
        </>
      ) : null}
    </div>
  );
}
