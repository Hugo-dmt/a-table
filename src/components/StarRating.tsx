import { Star } from 'lucide-react';

export interface StarRatingProps {
  value: number | null;
  onChange?: (rating: number) => void;
  size?: 'sm' | 'md' | 'lg';
  readonly?: boolean;
  showLabel?: boolean;
}

const ICON_SIZES: Record<'sm' | 'md' | 'lg', number> = {
  sm: 14,
  md: 18,
  lg: 22,
};

export function StarRating({
  value,
  onChange,
  size = 'md',
  readonly = false,
  showLabel = false,
}: StarRatingProps) {
  const current = value ?? 0;
  const isInteractive = !readonly && typeof onChange === 'function';
  const iconSize = ICON_SIZES[size];

  return (
    <div
      className={`star-rating star-rating--${size}${isInteractive ? ' is-interactive' : ''}`}
      role={isInteractive ? 'radiogroup' : 'img'}
      aria-label={
        current > 0 ? `Note : ${current} sur 5` : 'Recette non notée'
      }
    >
      <div className="star-rating-stars">
        {[1, 2, 3, 4, 5].map((star) => {
          const filled = star <= current;
          if (!isInteractive) {
            return (
              <span
                key={star}
                className={`star-item${filled ? ' is-filled' : ''}`}
                aria-hidden="true"
              >
                <Star
                  size={iconSize}
                  className="star-icon"
                  fill={filled ? 'currentColor' : 'none'}
                  strokeWidth={2}
                />
              </span>
            );
          }

          return (
            <button
              key={star}
              type="button"
              role="radio"
              aria-checked={current === star}
              aria-label={`Noter ${star} sur 5`}
              className={`star-btn${filled ? ' is-filled' : ''}`}
              onClick={() => onChange(star)}
            >
              <Star
                size={iconSize}
                className="star-icon"
                fill={filled ? 'currentColor' : 'none'}
                strokeWidth={2}
              />
            </button>
          );
        })}
      </div>

      {showLabel && (
        <span className="star-label">
          {current > 0 ? `${current}/5` : 'Non notée'}
        </span>
      )}
    </div>
  );
}
