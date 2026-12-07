import React from 'react';

export type CoverVariant = 'lighthouse' | 'reef' | 'storm';

export function getCoverVariant(title: string): CoverVariant {
  let hash = 0;
  for (let i = 0; i < title.length; i += 1) {
    hash = (hash * 31 + title.charCodeAt(i)) % 997;
  }
  if (hash % 3 === 0) return 'reef';
  if (hash % 3 === 1) return 'storm';
  return 'lighthouse';
}

const STARS = [
  [42, 54, 1.5],
  [108, 32, 1],
  [173, 66, 1.2],
  [236, 28, 0.8],
  [302, 52, 1.4],
  [366, 24, 0.9],
  [421, 62, 1.2],
  [486, 34, 1],
  [548, 76, 1.4],
  [76, 112, 0.8],
  [198, 106, 1],
  [280, 92, 0.8],
  [456, 108, 0.9],
  [526, 132, 0.8],
  [132, 158, 0.7],
  [514, 168, 1],
];

function LighthouseScene(): React.ReactElement {
  return (
    <>
      <ellipse className="cover-art__halo" cx="438" cy="126" rx="116" ry="88" />
      <circle className="cover-art__orb" cx="438" cy="126" r="34" />
      <path
        className="cover-art__ridge cover-art__ridge--far"
        d="M-20 238 L52 190 L96 208 L146 168 L204 214 L262 186 L324 230 L382 202 L444 236 L510 194 L570 228 L620 208 L620 320 L-20 320 Z"
      />
      <path className="cover-art__beam" d="M496 150 L636 108 L636 214 Z" />
      <path
        className="cover-art__ridge cover-art__ridge--near"
        d="M-20 278 C46 248 104 266 158 250 C214 234 258 258 312 272 C374 288 432 262 494 268 C540 272 582 286 620 278 L620 320 L-20 320 Z"
      />
      <g className="cover-art__tower">
        <path d="M486 210 L502 130 L522 130 L538 210 Z" />
        <rect x="478" y="206" width="68" height="8" rx="4" />
        <path d="M500 130 L512 110 L524 130 Z" />
        <rect x="506" y="144" width="12" height="18" rx="6" />
        <path d="M510 138 L550 126 L550 138 L510 150 Z" />
      </g>
      <path
        className="cover-art__wave"
        d="M-10 286 C54 274 102 294 166 286 C230 278 272 300 336 288 C398 276 446 300 510 288 C554 280 590 292 620 284"
      />
      <path
        className="cover-art__wave cover-art__wave--soft"
        d="M-10 302 C72 290 118 310 192 300 C266 290 312 312 384 302 C456 292 520 312 620 300"
      />
    </>
  );
}

function ReefScene(): React.ReactElement {
  return (
    <>
      <ellipse className="cover-art__halo" cx="300" cy="116" rx="210" ry="104" />
      <circle className="cover-art__orb" cx="454" cy="82" r="24" />
      <path
        className="cover-art__ridge cover-art__ridge--far"
        d="M-20 236 C50 210 112 232 174 218 C238 204 288 232 350 224 C414 216 462 238 528 216 C560 206 592 214 620 226 L620 320 L-20 320 Z"
      />
      <g className="cover-art__coral cover-art__coral--one">
        <path d="M84 292 C78 258 60 246 56 218 C54 202 66 196 76 208 C90 226 90 256 96 276 C100 246 114 224 132 216 C146 210 152 224 142 236 C126 254 120 270 116 294 Z" />
      </g>
      <g className="cover-art__coral cover-art__coral--two">
        <path d="M488 302 C482 272 464 258 466 234 C468 218 482 218 488 232 C496 250 492 272 500 288 C508 264 528 246 544 250 C558 254 554 270 542 278 C526 288 518 296 514 306 Z" />
      </g>
      <g className="cover-art__fish">
        <path d="M224 166 C246 146 284 148 304 164 C286 182 246 184 224 166 Z" />
        <path d="M304 164 L332 148 L328 178 Z" />
        <circle cx="248" cy="161" r="2.2" />
      </g>
      <g className="cover-art__bubbles">
        <circle cx="186" cy="120" r="4" />
        <circle cx="202" cy="92" r="2.5" />
        <circle cx="360" cy="106" r="3" />
        <circle cx="376" cy="78" r="2" />
        <circle cx="472" cy="154" r="2.5" />
      </g>
      <path
        className="cover-art__wave"
        d="M-10 286 C60 274 120 294 188 286 C256 278 310 300 378 288 C446 276 502 300 620 286"
      />
    </>
  );
}

function StormScene(): React.ReactElement {
  return (
    <>
      <ellipse className="cover-art__halo" cx="322" cy="190" rx="188" ry="96" />
      <path
        className="cover-art__cloud"
        d="M84 134 C92 106 122 92 150 104 C162 74 202 66 224 92 C244 76 278 84 286 112 C318 104 344 124 344 150 C344 170 328 182 306 182 L110 182 C86 182 70 162 74 142 C76 137 79 135 84 134 Z"
      />
      <path
        className="cover-art__bolt"
        d="M300 186 L270 242 L296 238 L278 292 L332 224 L304 228 L326 186 Z"
      />
      <path
        className="cover-art__ridge cover-art__ridge--far"
        d="M-20 258 L64 214 L118 234 L178 198 L238 238 L300 208 L360 242 L424 214 L488 246 L552 212 L620 244 L620 320 L-20 320 Z"
      />
      <path
        className="cover-art__ridge cover-art__ridge--near"
        d="M-20 292 C48 266 108 286 166 272 C230 258 276 284 338 280 C398 276 448 258 508 274 C552 286 588 280 620 292 L620 320 L-20 320 Z"
      />
      <g className="cover-art__rain">
        <path d="M148 196 L134 234" />
        <path d="M198 202 L184 240" />
        <path d="M248 190 L234 228" />
        <path d="M356 198 L342 236" />
        <path d="M406 188 L392 226" />
        <path d="M456 204 L442 242" />
      </g>
      <path
        className="cover-art__wave"
        d="M-10 298 C68 286 126 306 200 296 C274 286 330 310 404 298 C478 286 534 308 620 296"
      />
    </>
  );
}

export function ProjectCoverArt({ title }: { title: string }): React.ReactElement {
  const variant = getCoverVariant(title);
  return (
    <svg
      className={`cover-art cover-art--${variant}`}
      viewBox="0 0 600 320"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      <rect className="cover-art__sky" width="600" height="320" />
      <g className="cover-art__stars">
        {STARS.map(([cx, cy, r], index) => (
          <circle key={index} cx={cx} cy={cy} r={r} />
        ))}
      </g>
      {variant === 'lighthouse' ? <LighthouseScene /> : null}
      {variant === 'reef' ? <ReefScene /> : null}
      {variant === 'storm' ? <StormScene /> : null}
      <rect className="cover-art__vignette" width="600" height="320" />
    </svg>
  );
}

const HERO_STARS = [
  [78, 70, 1.6],
  [116, 48, 1],
  [172, 104, 1.2],
  [226, 42, 0.9],
  [296, 86, 1.3],
  [358, 36, 1],
  [424, 74, 1.5],
  [474, 128, 1],
  [520, 56, 0.9],
  [552, 164, 1.2],
  [84, 164, 0.8],
  [148, 212, 1],
  [332, 264, 0.8],
  [472, 246, 1],
  [238, 302, 0.9],
];

export function ShowcaseHeroArt(): React.ReactElement {
  return (
    <svg className="showcase-hero-art" viewBox="0 0 620 380" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id="showcaseHeroHalo" cx="50%" cy="50%" r="50%">
          <stop
            offset="0%"
            style={{ stopColor: 'var(--color-accent-primary)', stopOpacity: 0.5 }}
          />
          <stop
            offset="65%"
            style={{ stopColor: 'var(--color-accent-premium)', stopOpacity: 0.14 }}
          />
          <stop
            offset="100%"
            style={{ stopColor: 'var(--color-accent-premium)', stopOpacity: 0 }}
          />
        </radialGradient>
        <linearGradient id="showcaseHeroPageLeft" x1="0%" y1="0%" x2="100%" y2="70%">
          <stop offset="0%" style={{ stopColor: 'var(--ucs-color-paper)' }} />
          <stop offset="100%" style={{ stopColor: 'var(--color-accent-primary-soft)' }} />
        </linearGradient>
        <linearGradient id="showcaseHeroPageRight" x1="100%" y1="0%" x2="0%" y2="70%">
          <stop offset="0%" style={{ stopColor: 'var(--ucs-color-paper)' }} />
          <stop offset="100%" style={{ stopColor: 'var(--color-accent-secondary-soft)' }} />
        </linearGradient>
        <linearGradient id="showcaseHeroSpine" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" style={{ stopColor: 'var(--color-accent-premium)' }} />
          <stop offset="100%" style={{ stopColor: 'var(--color-accent-primary)' }} />
        </linearGradient>
      </defs>

      <circle cx="330" cy="190" r="190" fill="url(#showcaseHeroHalo)" />
      <ellipse className="showcase-hero-art__ring" cx="330" cy="206" rx="236" ry="82" />
      <ellipse
        className="showcase-hero-art__ring showcase-hero-art__ring--soft"
        cx="330"
        cy="206"
        rx="176"
        ry="54"
      />
      <g className="showcase-hero-art__stars">
        {HERO_STARS.map(([cx, cy, r], index) => (
          <circle key={index} cx={cx} cy={cy} r={r} />
        ))}
      </g>

      <g className="showcase-hero-art__book">
        <ellipse className="showcase-hero-art__shadow" cx="330" cy="306" rx="168" ry="34" />
        <path
          className="showcase-hero-art__cover showcase-hero-art__cover--back"
          d="M330 232 C270 204 198 204 132 228 L142 300 C204 278 270 280 330 306 C390 280 456 278 518 300 L528 228 C462 204 390 204 330 232 Z"
        />
        <path
          className="showcase-hero-art__page showcase-hero-art__page--left"
          d="M330 218 C274 190 202 190 140 214 L148 278 C208 258 272 260 330 286 Z"
          fill="url(#showcaseHeroPageLeft)"
        />
        <path
          className="showcase-hero-art__page showcase-hero-art__page--right"
          d="M330 218 C386 190 458 190 520 214 L512 278 C452 258 388 260 330 286 Z"
          fill="url(#showcaseHeroPageRight)"
        />
        <path
          className="showcase-hero-art__page-lines"
          d="M178 224 C214 214 252 216 286 228 M178 242 C214 232 252 234 286 246 M178 260 C214 250 252 252 286 264 M374 228 C408 216 446 214 482 224 M374 246 C408 234 446 232 482 242 M374 264 C408 252 446 250 482 260"
        />
        <path
          className="showcase-hero-art__spine"
          d="M330 218 C326 234 326 270 330 286 C334 270 334 234 330 218 Z"
          fill="url(#showcaseHeroSpine)"
        />
        <path
          className="showcase-hero-art__bookmark"
          d="M330 220 L344 226 L344 262 L330 252 L316 262 L316 226 Z"
        />
      </g>

      <g className="showcase-hero-art__orbit showcase-hero-art__orbit--one">
        <ellipse cx="330" cy="206" rx="258" ry="112" />
        <circle cx="572" cy="206" r="4" />
      </g>
      <g className="showcase-hero-art__orbit showcase-hero-art__orbit--two">
        <ellipse cx="330" cy="206" rx="206" ry="142" />
        <circle cx="154" cy="128" r="3" />
      </g>
      <path
        className="showcase-hero-art__flight"
        d="M94 128 C150 96 196 88 252 102 C228 92 214 76 210 62 C236 86 262 96 292 96"
      />
    </svg>
  );
}
