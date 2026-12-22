import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';

const FEED_CONFIG = {
  comments: {
    eyebrow: 'ALL COMMENTS',
    title: 'Student Comments',
    endpoint: '/api/comments',
    emptyText: 'No comments yet.',
    singular: 'comment',
  },
  ratings: {
    eyebrow: 'ALL RATINGS',
    title: 'Student Ratings',
    endpoint: '/api/ratings',
    emptyText: 'No ratings yet.',
    singular: 'rating',
  },
};

function formatDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function FeedbackFeed({ mode }) {
  const config = FEED_CONFIG[mode];
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    fetch(`${import.meta.env.VITE_API_URL}${config.endpoint}`)
      .then((res) => {
        if (!res.ok) throw new Error(`Request failed with status ${res.status}`);
        return res.json();
      })
      .then((data) => {
        if (!active) return;
        setItems(Array.isArray(data) ? data : []);
        setError(false);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        console.error(`Failed to load ${mode}:`, err);
        setItems([]);
        setError(true);
        setLoading(false);
      });
    return () => { active = false; };
  }, [config.endpoint, mode]);

  return (
    <div className="min-h-screen bg-paper px-4 sm:px-6 py-8 sm:py-14">
      <div className="mx-auto max-w-2xl">
        <div className="mb-6 sm:mb-8">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
            <Link
              to="/faculty"
              className="inline-block font-mono text-xs uppercase text-ivy border-b border-ivy/40 hover:border-ivy transition-colors"
            >
              ← Directory
            </Link>
            <div className="inline-flex rounded-full bg-white border border-rule p-1 shadow-sm">
              <Link
                to="/comments"
                className={`font-mono text-[11px] uppercase tracking-wider px-3 py-1 rounded-full transition-colors ${
                  mode === 'comments' ? 'bg-ink text-paper' : 'text-ink-soft hover:text-ink'
                }`}
              >
                Comments
              </Link>
              <Link
                to="/ratings"
                className={`font-mono text-[11px] uppercase tracking-wider px-3 py-1 rounded-full transition-colors ${
                  mode === 'ratings' ? 'bg-ink text-paper' : 'text-ink-soft hover:text-ink'
                }`}
              >
                Ratings
              </Link>
            </div>
          </div>

          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-oxblood">
            {config.eyebrow}
          </p>
          <h1 className="font-display text-3xl sm:text-4xl text-ink mt-1">{config.title}</h1>
          {!loading && !error && (
            <p className="text-ink-soft text-sm mt-1">
              {items.length.toLocaleString()} {config.singular}{items.length !== 1 ? 's' : ''} in sequence
            </p>
          )}
        </div>

        <div className="rounded-2xl bg-white shadow-sm divide-y divide-rule overflow-hidden">
          {loading && (
            <div className="p-5 sm:p-6 space-y-4">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-16 bg-paper-raised/60 rounded animate-pulse" />
              ))}
            </div>
          )}

          {!loading && error && (
            <p className="p-8 text-center text-sm text-oxblood">
              Failed to load {mode}. Please try again.
            </p>
          )}

          {!loading && !error && items.length === 0 && (
            <p className="p-8 text-center text-sm text-ink-soft italic">
              {config.emptyText}
            </p>
          )}

          {!loading && !error && items.map((item, idx) => (
            <div key={item.id} className="p-4 sm:p-5 hover:bg-paper-raised/30 transition-colors">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-4">
                <Link
                  to={`/faculty/${encodeURIComponent(item.faculty_name)}`}
                  className="group inline-flex flex-wrap items-center gap-2 min-w-0"
                >
                  <span className="font-mono text-xs text-ink-soft shrink-0">
                    #{idx + 1}
                  </span>
                  <span className="font-display text-base sm:text-lg text-ink group-hover:text-brass-dark transition-colors">
                    {item.faculty_name}
                  </span>
                  <span className="font-mono text-[10px] uppercase tracking-wider text-ivy border border-ivy/30 rounded-full px-2 py-0.5 shrink-0">
                    {item.faculty_department}
                  </span>
                </Link>
                {item.created_at && (
                  <span className="font-mono text-[10px] uppercase tracking-wider text-ink-soft shrink-0 pl-6 sm:pl-0">
                    {formatDate(item.created_at)}
                  </span>
                )}
              </div>

              {mode === 'comments' ? (
                <div className="mt-2.5 pl-0 sm:pl-6">
                  <p className="italic text-ink text-sm leading-relaxed">"{item.text}"</p>
                  {item.semester && (
                    <p className="font-mono text-[10px] uppercase tracking-wider text-ink-soft mt-1.5">
                      {item.semester}
                    </p>
                  )}
                </div>
              ) : (
                <div className="mt-2 pl-0 sm:pl-6 flex items-center gap-2">
                  <span className="text-brass text-sm tracking-wider" aria-label={`${item.score} out of 5 stars`}>
                    {'★'.repeat(item.score)}
                    <span className="text-rule">{'★'.repeat(Math.max(0, 5 - item.score))}</span>
                  </span>
                  <span className="font-mono text-xs text-ink-soft">
                    {item.score}/5
                  </span>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default FeedbackFeed;
