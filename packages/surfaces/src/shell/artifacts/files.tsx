import { Button, IconButton, PlusIcon, TrashIcon } from "@liberty/ds";
import { useRef, useState } from "react";
import { download, filePath, removeFile, uploadFile } from "./api";
import type { ArtifactWire } from "./model";
import { sizeText } from "./model";

/** Files kept with an output. Each one is a download, never opened inside Liberty. */
export function Files({ art, onChanged }: { art: ArtifactWire; onChanged: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<string | null>(null);

  const add = async (file: File) => {
    const res = await uploadFile(art.id, file);
    setMessage(res.ok ? null : res.error);
    if (res.ok) onChanged();
  };

  return (
    <section aria-label="Files" className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <p className="text-subhead">Files</p>
        <span className="flex-1" />
        <input
          ref={input}
          type="file"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void add(file);
          }}
        />
        <Button
          variant="secondary"
          size="sm"
          icon={<PlusIcon />}
          onClick={() => {
            input.current?.click();
          }}
        >
          Add a file
        </Button>
      </div>
      {message !== null ? <p role="alert" className="text-label text-attention-text">{message}</p> : null}
      {art.files.length === 0 ? <p className="text-label text-ink-3">No files. Up to 20 files of 5 MB each stay with this output.</p> : null}
      <ul className="flex flex-col divide-y divide-line">
        {art.files.map((file) => (
          <li key={file.id} className="flex items-center gap-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-body-sm">{file.name}</p>
              <p className="text-caption text-ink-3 tabular-nums">
                {file.mime} · {sizeText(file.size)}
              </p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                void download(filePath(art.id, file.id), file.name).then(setMessage);
              }}
            >
              Download
            </Button>
            <IconButton
              label={`Remove ${file.name}`}
              icon={<TrashIcon />}
              onClick={() => {
                void removeFile(art.id, file.id).then((res) => {
                  setMessage(res.ok ? null : res.error);
                  if (res.ok) onChanged();
                });
              }}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
