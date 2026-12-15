"use client";

import { useRef, useState, useTransition } from "react";
import { Check, Camera } from "lucide-react";
import { Btn, H, Body, Label, Dialog } from "@/components/ds";
import { preparePhoto } from "@/lib/recipes/photo";
import { uploadRecipePhoto } from "@/app/(app)/recipes/actions";

export function FinishOverlay({ recipeId, onClose }: { recipeId: string; onClose: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [base64, setBase64] = useState<string | null>(null);
  const [contentType, setContentType] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  function pickFile(file: File) {
    setError(null);
    start(async () => {
      try {
        const photo = await preparePhoto(file);
        setContentType(photo.contentType);
        setPreviewUrl(photo.dataUrl);
        setBase64(photo.base64);
      } catch (error) {
        setError((error as Error).message);
      }
    });
  }

  function save() {
    if (!base64) return;
    setError(null);
    start(async () => {
      const r = await uploadRecipePhoto({
        recipeId,
        base64,
        contentType: contentType ?? "image/jpeg",
      }).catch(() => ({ error: "Upload failed. Your photo is still here for another try." }));
      if ("error" in r && r.error) {
        setError(r.error);
        return;
      }
      setSaved(true);
      // Brief beat so the user sees the "saved" state before the route
      // change snaps them back to the recipe.
      setTimeout(onClose, 600);
    });
  }

  return (
    <Dialog
      open
      onClose={() => {
        if (!pending) onClose();
      }}
      title="Optional photo of your meal"
    >
      <div className="w-full p-6 flex flex-col items-center gap-6 text-center">
        <Label>finished cooking</Label>
        <H size="lg">Nice work.</H>
        <Body size="sm" dim>
          A private photo will replace the recipe image in your library. You can skip this step.
        </Body>

        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) pickFile(f);
            e.target.value = "";
          }}
        />

        {previewUrl ? (
          <div className="w-full flex flex-col gap-3">
            <div className="w-full aspect-square rounded-card overflow-hidden border border-ink-l bg-paper-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={previewUrl} alt="finished dish" className="w-full h-full object-cover" />
            </div>
            <div className="flex items-center gap-2">
              <Btn variant="primary" onClick={save} disabled={pending || saved} full>
                <span className="inline-flex items-center justify-center gap-1.5">
                  {saved ? (
                    <>
                      <Check size={16} /> Saved
                    </>
                  ) : (
                    <>{pending ? "Saving…" : "Use as recipe photo"}</>
                  )}
                </span>
              </Btn>
              <Btn
                variant="outline"
                onClick={() => {
                  setPreviewUrl(null);
                  setBase64(null);

                  setContentType(null);
                }}
                disabled={pending || saved}
              >
                Retake
              </Btn>
            </div>
          </div>
        ) : (
          <Btn variant="primary" size="lg" disabled={pending} onClick={() => fileRef.current?.click()} full>
            <span className="inline-flex items-center justify-center gap-2">
              <Camera size={18} /> Take a photo
            </span>
          </Btn>
        )}

        <button
          type="button"
          onClick={onClose}
          disabled={pending}
          className="text-ink-3 hover:text-ink text-[13px] underline underline-offset-2 disabled:opacity-50"
        >
          Close cook mode
        </button>

        {error ? (
          <Body size="xs" className="text-danger">
            {error}
          </Body>
        ) : null}
      </div>
    </Dialog>
  );
}
