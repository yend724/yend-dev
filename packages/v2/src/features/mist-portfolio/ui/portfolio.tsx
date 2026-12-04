import { CERTIFICATIONS, SOCIALS } from "@/shared/config/profile";
import { LIBRARIES, PLAYGROUNDS, WEB_APPS } from "@/shared/config/project";

import styles from "./portfolio.module.css";
import { MistStage } from "./stage";
import { Thumbnail } from "./thumbnail";

const writing = WEB_APPS.find((project) => project.title === "YEND WRITING");
const apps = WEB_APPS.filter((project) => project !== writing);

const SocialLinks = () => (
  <nav aria-label="ソーシャルリンク" className={styles.socials}>
    {writing && <a href={writing.app}>個人ブログ</a>}
    {SOCIALS.map(({ id, label, href }) => (
      <a key={id} href={href}>
        {label}
      </a>
    ))}
  </nav>
);

const SiteLink = ({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}) => (
  <a href={href} className={styles.link}>
    {children}
    <span aria-hidden="true">↗</span>
  </a>
);

export const MistPortfolio = () => (
  <div className={styles.portfolio}>
    <a className={styles.skip} href="#works">
      作品へ移動
    </a>
    <MistStage />
    <header className={styles.masthead}>
      <span>YEND.DEV</span>
    </header>
    <main>
      <section
        className={styles.hero}
        data-mist-section="hero"
        aria-labelledby="name"
      >
        <div className={styles.identity}>
          <h1 id="name">YEND</h1>
          <p className={styles.handle}>@yend724</p>
          <SocialLinks />
        </div>
        <a
          className={styles.scroll}
          href="#works"
          aria-label="スクロールして作品へ"
        >
          Scroll to explore <span aria-hidden="true">↓</span>
        </a>
      </section>

      <section
        id="works"
        data-mist-section="works"
        className={`${styles.section} ${styles.works}`}
        aria-labelledby="works-title"
      >
        <div className={styles.sectionIntro}>
          <h2 id="works-title">Web apps</h2>
        </div>
        <div className={styles.workList}>
          {apps.map((project, index) => (
            <article className={styles.work} key={project.app}>
              {project.thumbnail && (
                <Thumbnail src={project.thumbnail} href={project.app} />
              )}
              <div className={styles.workCopy}>
                <h3 className={index < 2 ? styles.featuredTitle : undefined}>
                  <a href={project.app}>{project.title}</a>
                </h3>
                <p>{project.description}</p>
                <div className={styles.links}>
                  <SiteLink href={project.app}>サイト</SiteLink>
                  {project.github && (
                    <SiteLink href={project.github}>GitHub</SiteLink>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section
        id="libraries"
        data-mist-section="libraries"
        className={`${styles.section} ${styles.libraries}`}
        aria-labelledby="libraries-title"
      >
        <h2 id="libraries-title">Libraries</h2>
        <div className={styles.libraryList}>
          {LIBRARIES.map((project) => (
            <article key={project.npm} className={styles.library}>
              <h3>{project.title}</h3>
              <p>{project.description}</p>
              <div className={styles.links}>
                <SiteLink href={project.npm}>npm</SiteLink>
                <SiteLink href={project.github}>GitHub</SiteLink>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section
        id="playground"
        data-mist-section="playground"
        className={`${styles.section} ${styles.playground}`}
        aria-labelledby="playground-title"
      >
        <div className={styles.sectionIntro}>
          <h2 id="playground-title">Playground</h2>
        </div>
        <div className={styles.workList}>
          {PLAYGROUNDS.map((project) => (
            <article key={project.url} className={styles.work}>
              {project.thumbnail && (
                <Thumbnail src={project.thumbnail} href={project.url} />
              )}
              <div className={styles.workCopy}>
                <h3>
                  <a href={project.url}>{project.title}</a>
                </h3>
                <p>{project.description}</p>
                <div className={styles.links}>
                  <SiteLink href={project.url}>サイト</SiteLink>
                  {project.github && (
                    <SiteLink href={project.github}>GitHub</SiteLink>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section
        id="about"
        data-mist-section="about"
        className={`${styles.section} ${styles.about}`}
        aria-labelledby="about-title"
      >
        <h2 id="about-title">Qualifications</h2>
        <dl className={styles.qualifications}>
          {CERTIFICATIONS.map(({ name, date }) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>
                <time dateTime={date.replace("/", "-")}>{date}</time>
              </dd>
            </div>
          ))}
        </dl>
        <footer className={styles.footer}>
          <a
            className={styles.signature}
            href="#name"
            aria-label="ページの先頭へ"
          >
            YEND
          </a>
          <p className={styles.handle}>@yend724</p>
          <SocialLinks />
          <p className={styles.copyright}>All rights reserved 2024, YEND.</p>
        </footer>
      </section>
    </main>
  </div>
);
