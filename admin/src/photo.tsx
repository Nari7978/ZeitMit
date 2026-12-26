import { useEffect, useState, type CSSProperties } from 'react';
import { API_URL, photoSrc, session } from './api';

/**
 * A private photo (ID document, selfies): fetched with the session in the Authorization header and shown from a local
 * blob URL, so the session token never appears in a URL (logs, history). Public photos use their normal URL.
 * Returns undefined while loading and '' if it couldn't be loaded.
 */
export function usePhoto(url: string | null | undefined, priv = true): string | undefined {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    if (!url) { setSrc(undefined); return; }
    if (!priv) { setSrc(photoSrc(url)); return; }
    let alive = true;
    let obj = '';
    setSrc(undefined);
    fetch(API_URL + url, { headers: { Authorization: `Bearer ${session.get() ?? ''}` } })
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
      .then((b) => {
        obj = URL.createObjectURL(b);
        if (alive) setSrc(obj);
        else URL.revokeObjectURL(obj);
      })
      .catch(() => { if (alive) setSrc(''); });
    return () => {
      alive = false;
      if (obj) URL.revokeObjectURL(obj);
    };
  }, [url, priv]);
  return src;
}

/** A photo that opens full size in a new tab. */
export function PhotoLink({ url, priv = false, alt, className, style }: { url: string; priv?: boolean; alt: string; className?: string; style?: CSSProperties }) {
  const src = usePhoto(url, priv);
  if (src === '') return <div className="err">Couldn’t load the photo.</div>;
  if (!src) return <div className={className} style={{ ...style, background: 'var(--cream)' }} aria-busy="true" aria-label={`${alt} (loading)`} />;
  return <a href={src} target="_blank" rel="noreferrer"><img className={className} style={style} src={src} alt={alt} /></a>;
}
