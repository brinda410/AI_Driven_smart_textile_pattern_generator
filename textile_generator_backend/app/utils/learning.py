"""Learning from feedback: a Thompson-sampling bandit over prompt "design directions".

Each generation is made with one design direction (a set of aesthetic prompt modifiers).
Users rate results 👍 / 👎. For every (style, direction) the ratings form a Beta posterior
Beta(1 + likes, 1 + dislikes). To pick the direction for a new generation we draw one sample
from each posterior and take the highest:

- directions people like get chosen more and more often (exploitation), while
- rarely-tried directions still get picked sometimes, because their posteriors are wide (exploration).

So the system improves its own prompts from user feedback with no retraining of the
diffusion model, and the learned preferences are visible at /api/learning.
"""
from typing import Optional

import numpy as np
from sqlalchemy import case, func

VARIANTS = {
    'heritage': 'museum archive heritage textile, hand-crafted look, natural vegetable dyes, slight hand-made irregularity',
    'luxury': 'luxury couture silk fabric, rich jewel-tone colours, fine gold zari accents, elegant balanced composition',
    'contemporary': 'contemporary designer print, bold clean shapes, generous negative space, modern home decor',
    'botanical': 'lush botanical detail, flowing vines and blossoms, graceful rhythm, fine linework',
    'dense': 'dense all-over ornament, intricate filigree detail, crisp sharp motifs, maximalist',
}


def _counts(style: str) -> dict[str, tuple[int, int]]:
    from app.models import Generation, db
    rows = (db.session.query(Generation.variant,
                             func.sum(case((Generation.rating == 1, 1), else_=0)),
                             func.sum(case((Generation.rating == -1, 1), else_=0)))
            .filter(Generation.style == style, Generation.variant.isnot(None))
            .group_by(Generation.variant).all())
    found = {v: (int(l or 0), int(d or 0)) for v, l, d in rows}
    return {v: found.get(v, (0, 0)) for v in VARIANTS}


def choose_variant(style: str, rng: Optional[np.random.Generator] = None) -> str:
    rng = rng or np.random.default_rng()
    counts = _counts(style)
    samples = {v: rng.beta(1 + likes, 1 + dislikes) for v, (likes, dislikes) in counts.items()}
    return max(samples, key=samples.get)


def learning_stats(styles: list[str]) -> list[dict]:
    out = []
    for style in styles:
        counts = _counts(style)
        variants = [{'variant': v, 'likes': l, 'dislikes': d, 'ratings': l + d,
                     'preference': round((1 + l) / (2 + l + d), 3)}  # posterior mean
                    for v, (l, d) in counts.items()]
        variants.sort(key=lambda r: -r['preference'])
        out.append({'style': style, 'ratings': sum(r['ratings'] for r in variants),
                    'best': variants[0]['variant'] if variants[0]['ratings'] else None, 'variants': variants})
    return out
