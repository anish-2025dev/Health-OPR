import { Card } from '@/components/ui';
import { BED_STATUS, WARD_TYPE } from './ipd-api';

/**
 * Beds grouped by ward. Each tile shows the bed code, its status as a word (colour is only a second
 * cue) and, when occupied, the patient. Clicking a tile selects it for the action panel.
 */
export function BedBoard({ wards, beds, selectedId, onSelect }) {
  if (wards.length === 0) {
    return (
      <Card title="Bed board">
        <p className="text-sm text-ink-500">
          No wards yet. A manager can add wards and beds below.
        </p>
      </Card>
    );
  }
  return (
    <div className="space-y-4">
      {wards.map((w) => {
        const wardBeds = beds.filter((b) => b.ward.id === w.id);
        return (
          <Card
            key={w.id}
            title={`${w.name} · ${WARD_TYPE[w.wardType] ?? w.wardType}`}
            actions={
              <span className="text-xs text-ink-600">
                {w.beds.available} free · {w.beds.occupied} occupied
                {w.beds.maintenance ? ` · ${w.beds.maintenance} maintenance` : ''}
              </span>
            }
          >
            {wardBeds.length === 0 && <p className="text-sm text-ink-500">No beds in this ward.</p>}
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
              {wardBeds.map((b) => {
                const s = BED_STATUS[b.status] ?? BED_STATUS.available;
                return (
                  <li key={b.id}>
                    <button
                      type="button"
                      onClick={() => onSelect(b.id)}
                      aria-pressed={selectedId === b.id}
                      className={`w-full rounded-xl border-2 px-3 py-2 text-left text-sm ${s.tile} ${
                        selectedId === b.id ? 'ring-[3px] ring-reward' : ''
                      }`}
                    >
                      {/* Spoken name from content, not aria-label, so it contains the visible words (WCAG 2.5.3). */}
                      <span className="sr-only">
                        {`Bed ${b.bedCode}: ${s.label}${b.admission ? `, ${b.admission.patient.fullName}` : ''}`}
                      </span>
                      <span aria-hidden="true" className="block font-bold">
                        {b.bedCode}
                      </span>
                      <span aria-hidden="true" className="block text-xs font-semibold">
                        {s.label}
                      </span>
                      {b.admission && (
                        <span aria-hidden="true" className="block truncate text-xs">
                          {b.admission.patient.fullName}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>
        );
      })}
    </div>
  );
}
