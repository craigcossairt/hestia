"use client";

import { useRef, useState, useTransition } from "react";
import { Camera, Trash2 } from "lucide-react";
import { setStepPhoto } from "@/app/(app)/recipes/actions";
import { preparePhoto } from "@/lib/recipes/photo";

export function StepPhoto({ url, number }: { url?: string | null; number: number }) {
  if (!url || !/^(?:\/api\/recipes\/photos\/[0-9a-f-]{36}$|https:\/\/)/i.test(url)) return null;
  return (
    // An authenticated image must be fetched with the viewer's own cookies.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt={`Step ${number}`}
      loading="lazy"
      className="max-w-full w-auto max-h-56 rounded-xl object-contain mb-2"
    />
  );
}

export function StepPhotoControl({
  recipeId,
  revision,
  stepId,
  number,
  photoUrl,
  disabled,
}: {
  recipeId: string;
  revision: string;
  stepId: string;
  number: number;
  photoUrl?: string | null;
  disabled?: boolean;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [url, setUrl] = useState(photoUrl);
  function save(file: File | null) {
    setError("");
    start(async () => {
      try {
        const base64 = file ? (await preparePhoto(file)).base64 : null;
        const result = await setStepPhoto({ recipeId, revision, stepId, base64 });
        if ("error" in result) setError(result.error || "Couldn’t save this photo.");
        else setUrl(result.url);
      } catch {
        setError("Couldn’t save this photo. Check your connection and try a smaller image.");
      }
    });
  }
  return (
    <fieldset className="min-w-0" disabled={pending || disabled}>
      <StepPhoto url={url} number={number} />
      <div className="flex gap-1 items-center text-sm text-ink-3">
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          aria-label={`Choose photo for step ${number}`}
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (file) save(file);
          }}
        />
        <button
          type="button"
          className="inline-flex gap-2 min-h-11 min-w-11 items-center justify-center hover:text-ink"
          onClick={() => fileRef.current?.click()}
          aria-label={`${url ? "Replace" : "Add"} photo for step ${number}`}
        >
          <Camera size={17} aria-hidden />
          {pending ? "Saving…" : url ? "Replace" : "Step photo"}
        </button>
        {url && (
          <button
            type="button"
            className="grid place-items-center min-h-11 min-w-11 hover:text-ink"
            aria-label={`Remove photo for step ${number}`}
            onClick={() => save(null)}
          >
            <Trash2 size={16} aria-hidden />
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm">
          {error}
        </p>
      )}
    </fieldset>
  );
}
