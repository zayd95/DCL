import React, { useEffect, useState } from 'react';
import { edition, reviewText } from '../brain/review';
import type { Facts } from '../brain/brief';
import { readBrief } from './readBrief';

type Report = { slot: ReturnType<typeof edition>; facts: Facts };

// Mounted only on the active, isolated direction home. Nothing is scheduled
// outside the tab and no ledger contents are persisted.
export function DirectionReview({
  locked,
  open,
}: {
  locked: boolean;
  open: (title: string, text: string, id: string) => void;
}) {
  const [report, setReport] = useState<Report>();
  useEffect(() => {
    let generation = 0;
    let last = '';
    function refresh(force = false) {
      const slot = edition();
      if (document.hidden || (!force && slot.id + slot.time === last)) return;
      last = slot.id + slot.time;
      const request = ++generation;
      setReport(prev=>prev?.slot.id===slot.id ? prev : undefined);
      void readBrief(slot)
        .catch(() => ({}))
        .then((facts) => {
          if (request === generation && edition().id === slot.id) setReport({ slot, facts });
        });
    }
    const resume = () => refresh(true);
    refresh();
    const timer = window.setInterval(() => refresh(), 30000);
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('online', resume);
    return () => {
      generation++;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('online', resume);
    };
  }, []);
  if (!report) return null;
  const { slot, facts } = report;
  const headline = facts.supply?.includes(' · DLC ')
    ? facts.supply.split('\n')[0]
    : facts.audit?.includes('point(s)')
      ? facts.audit
      : facts.clients || 'Registres à vérifier';
  return (
    <div className="oury-drafts">
      <button
        className="text-left"
        disabled={locked}
        onClick={() => open(slot.title, reviewText(slot, facts), slot.id)}
      >
        <div>
          <strong>
            {slot.title} · {slot.time} Dakar
          </strong>
          <br />
          {headline.split('\n')[0]}
        </div>
      </button>
    </div>
  );
}
