import React from 'react';

export function EmptyState({ title, text }: { title: string; text: string }) {
  return (
    <section className="dg-empty" aria-label={title}>
      <h2 className="dg-h2">{title}</h2>
      <p className="dg-muted">{text}</p>
    </section>
  );
}
