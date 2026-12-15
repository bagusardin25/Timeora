"use client";

import { Repeat } from "lucide-react";

import { useI18n } from "@/components/i18n-provider";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

export type RecurringScope = "this" | "all";

/** Asks whether an edit or delete applies to one occurrence or the whole series. */
export function RecurringScopeDialog({
  open,
  mode,
  busy,
  onChoose,
  onCancel,
}: {
  open: boolean;
  mode: "edit" | "delete";
  busy?: boolean;
  onChoose: (scope: RecurringScope) => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  return (
    <AlertDialog open={open} onOpenChange={(next) => { if (!next) onCancel(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-violet-100 dark:bg-violet-900/30">
            <Repeat className="h-6 w-6 text-violet-600 dark:text-violet-300" />
          </div>
          <AlertDialogTitle className="text-center">
            {mode === "delete" ? t("recurring.deleteTitle") : t("recurring.editTitle")}
          </AlertDialogTitle>
          <AlertDialogDescription className="text-center">{t("recurring.scopeDesc")}</AlertDialogDescription>
        </AlertDialogHeader>
        <div className="flex flex-col gap-2">
          <Button
            variant={mode === "delete" ? "destructive" : "default"}
            disabled={busy}
            className="min-h-11 rounded-xl"
            onClick={() => onChoose("this")}
          >
            {t("recurring.thisEvent")}
          </Button>
          <Button variant="outline" disabled={busy} className="min-h-11 rounded-xl" onClick={() => onChoose("all")}>
            {t("recurring.allEvents")}
          </Button>
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy} className="min-h-11 w-full rounded-xl">
            {t("calendar.deleteCancel")}
          </AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
