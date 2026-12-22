"use client";

import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  Field,
  Textarea,
  type ButtonProps,
} from "@taskora/ui";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";

/**
 * Action à confirmer, avec motif quand la décision touche un membre : le motif
 * est enregistré et, le plus souvent, montré à la personne concernée (CDC 12).
 */
export function ConfirmAction({
  trigger,
  title,
  description,
  confirmLabel,
  reason,
  reasonLabel,
  reasonRequired,
  danger,
  onConfirm,
  children,
}: {
  trigger: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  confirmLabel: string;
  reason?: boolean;
  reasonLabel?: string;
  reasonRequired?: boolean;
  danger?: boolean;
  /** Renvoie false pour garder la boîte ouverte (échec déjà signalé). */
  onConfirm: (reason: string) => Promise<unknown>;
  children?: ReactNode;
}) {
  const t = useTranslations("common");
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const tooShort = Boolean(reason && reasonRequired && text.trim().length < 5);
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
        if (!value) setText("");
      }}
    >
      <span onClick={() => setOpen(true)} className="contents">
        {trigger}
      </span>
      <DialogContent
        title={title}
        description={description}
        closeLabel={t("close")}
      >
        {children}
        {reason ? (
          <Field
            label={reasonLabel ?? t("reason")}
            optional={reasonRequired ? undefined : t("optional")}
          >
            {(props) => (
              <Textarea
                rows={3}
                value={text}
                onChange={(event) => setText(event.target.value)}
                {...props}
              />
            )}
          </Field>
        ) : null}
        <DialogActions>
          <Button variant="secondary" onClick={() => setOpen(false)}>
            {t("cancel")}
          </Button>
          <Button
            variant={danger ? "danger" : "primary"}
            pending={pending}
            disabled={tooShort}
            onClick={async () => {
              setPending(true);
              try {
                const result = await onConfirm(text.trim());
                if (result !== false) {
                  setOpen(false);
                  setText("");
                }
              } finally {
                setPending(false);
              }
            }}
          >
            {confirmLabel}
          </Button>
        </DialogActions>
      </DialogContent>
    </Dialog>
  );
}

export type { ButtonProps };
