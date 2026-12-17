import { useRef } from 'react';

import { useOnClickOutside, useOnEscape } from '@renderer/lib/useDismiss';
import { usePointerMenu } from '@renderer/lib/usePointerMenu';
import { useProfile } from '@renderer/state/useProfile';
import { Icon } from '@renderer/components/ui/Icon';
import styles from './ContinueMenu.module.css';

export interface ContinueMenuTarget {
  /** What progress is stored against — an episode id for a show. */
  id: string;
  /** The catalog item, which is what the sidebar can open. */
  itemId: string;
  title: string;
  x: number;
  y: number;
}

interface ContinueMenuProps {
  target: ContinueMenuTarget;
  onClose: () => void;
  /** Names the deck the entry leaves — "row" on the stage, "list" in the drawer. */
  place: 'row' | 'list';
  /**
   * Offered where a plain click does something else. On the stage a poster
   * click already opens the details; in the drawer a click resumes.
   */
  onDetails?: () => void;
}

/**
 * Right-click menu for one Continue Watching entry, shared by the stage and
 * the top bar's drawer so the two cannot drift apart. Labels stay short: the
 * menu is exactly as wide as its longest one.
 */
export function ContinueMenu({
  target,
  onClose,
  place,
  onDetails
}: ContinueMenuProps): React.JSX.Element {
  const setFinished = useProfile((s) => s.setFinished);
  const clearProgress = useProfile((s) => s.clearProgress);
  const menuRef = useRef<HTMLDivElement>(null);

  useOnClickOutside(menuRef, onClose);
  useOnEscape(onClose);
  usePointerMenu(menuRef, target);

  return (
    <div ref={menuRef} className={styles.menu} role="menu" aria-label={target.title}>
      <button
        type="button"
        role="menuitem"
        className={styles.menuItem}
        onClick={() => {
          // Marked against what was watched — the episode, not the show, or
          // finishing one would retire the whole series.
          void setFinished(target.id, true);
          onClose();
        }}
      >
        <Icon name="check" size={14} />
        Mark as watched
      </button>
      <button
        type="button"
        role="menuitem"
        className={styles.menuItem}
        onClick={() => {
          /*
           * Forgetting, not finishing. `setFinished` records that the film was
           * watched and keeps the position; this drops the entry outright, so
           * the film returns to the deck from the start the next time it is
           * played. That is the difference between "I have seen this" and "I am
           * not part-way through this after all".
           */
          void clearProgress(target.id);
          onClose();
        }}
      >
        <Icon name="close" size={14} />
        Remove from this {place}
      </button>
      {onDetails && (
        <button
          type="button"
          role="menuitem"
          className={styles.menuItem}
          onClick={() => {
            onDetails();
            onClose();
          }}
        >
          <Icon name="info" size={14} />
          Show details
        </button>
      )}
    </div>
  );
}
