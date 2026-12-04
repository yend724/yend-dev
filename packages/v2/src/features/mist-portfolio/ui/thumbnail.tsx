"use client";

import Image from "next/image";
import { useState } from "react";

import styles from "./portfolio.module.css";

export const Thumbnail = ({ src, href }: { src: string; href: string }) => {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <a
      href={href}
      className={styles.thumbnail}
      tabIndex={-1}
      aria-hidden="true"
    >
      <Image
        src={src}
        alt=""
        width={1200}
        height={630}
        loading="lazy"
        sizes="(max-width: 760px) 90vw, 48vw"
        onError={() => setFailed(true)}
      />
    </a>
  );
};
