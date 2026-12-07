import { toast } from "@liberty/ds";
import { useEffect, useRef } from "react";

interface SpeechResult {
  readonly isFinal: boolean;
  readonly 0: { readonly transcript: string };
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { readonly results: ArrayLike<SpeechResult> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start(): void;
  stop(): void;
}
type RecognitionConstructor = new () => Recognition;

function recognitionClass(): RecognitionConstructor | null {
  const scope = window as unknown as { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

/**
 * The composer's voice toggle, backed by the browser's own speech recognition. While `listening` is on it hears you;
 * when it goes off the words are sent once. A browser without it says so and stays quiet.
 */
export function useVoice(listening: boolean, setListening: (on: boolean) => void, onWords: (text: string) => void): void {
  const words = useRef(onWords);
  useEffect(() => {
    words.current = onWords;
  });
  useEffect(() => {
    if (!listening) return;
    const Speech = recognitionClass();
    if (!Speech) {
      toast("Voice isn’t available in this browser. Type instead.");
      setListening(false);
      return;
    }
    const heard: string[] = [];
    const recognition = new Speech();
    recognition.lang = navigator.language;
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      heard.length = 0;
      for (const result of Array.from(event.results)) if (result.isFinal) heard.push(result[0].transcript.trim());
    };
    recognition.onerror = () => {
      toast("I couldn’t hear that. Check the microphone and try again.");
    };
    recognition.onend = () => {
      setListening(false);
      const text = heard.join(" ").trim();
      if (text) words.current(text);
    };
    recognition.start();
    return () => {
      recognition.onerror = null;
      recognition.stop();
    };
  }, [listening, setListening]);
}
