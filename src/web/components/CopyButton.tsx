import { useEffect, useState } from 'react';

export function CopyButton({ text, label, className }: { text: string; label: string; className?: string }) {
  const [result, setResult] = useState<'copied' | 'failed'>();

  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => setResult(undefined), 2000);
    return () => clearTimeout(timer);
  }, [result]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setResult('copied');
    } catch {
      // Browsers only allow this over HTTPS or on localhost.
      setResult('failed');
    }
  }

  return (
    <button type="button" className={className} onClick={copy} aria-live="polite">
      {result === 'copied' ? 'Copied' : result === 'failed' ? "Couldn't copy" : label}
    </button>
  );
}
