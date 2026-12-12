import type { StreamRef } from "@liberty/domain";
import { FileDrop } from "@liberty/ds";
import type { FileDropHandle } from "@liberty/ds";
import type { Ref } from "react";
import { MAX_SKILL_FILE_BYTES, parseSkillFile } from "./import-file";
import type { ParseFileResult } from "./import-file";

export const SKILL_FILE_ACCEPT = ".json,.skill.json,.md,.markdown,.txt,application/json,text/markdown,text/plain";

/** Reads and parses a dropped or picked skill file safely before contacting the server. */
export async function readSkillUpload(file: File, stream: StreamRef): Promise<ParseFileResult> {
  if (file.size > MAX_SKILL_FILE_BYTES) {
    return { ok: false, why: "Skill files must be 80,000 bytes or smaller." };
  }
  try {
    const text = await file.text();
    return parseSkillFile(file.name, text, stream);
  } catch {
    return { ok: false, why: "Could not read that file." };
  }
}

export interface SkillUploadDropProps {
  readonly pickerRef: Ref<FileDropHandle>;
  readonly disabled?: boolean;
  readonly onFile: (file: File) => void;
}

/** Dashed dropzone card ending the `Yours` skills grid and sharing its picker with the header Upload button. */
export function SkillUploadDrop({ pickerRef, disabled = false, onFile }: SkillUploadDropProps) {
  return (
    <FileDrop
      pickerRef={pickerRef}
      accept={SKILL_FILE_ACCEPT}
      disabled={disabled}
      label="Upload skill file"
      hint={
        <>
          Drop a skill file here
          <br />
          or click to choose one
        </>
      }
      onFile={onFile}
    />
  );
}
