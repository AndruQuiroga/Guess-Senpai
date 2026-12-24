"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type RefObject,
} from "react";

import {
  useTitleSuggestions,
  type SuggestionSource,
  type TitleSuggestion,
} from "../../hooks/useTitleSuggestions";

export interface TitleGuessSelection {
  value: string;
  suggestionId?: number;
  /** Picked from the list, or typed exactly as a listed title. */
  resolved: boolean;
  /** The search for this text failed, so it could not be resolved. */
  searchUnavailable?: boolean;
}

export interface TitleGuessFieldHandle {
  submit(): TitleGuessSelection | null;
  focus(): void;
  close(): void;
}

interface TitleGuessFieldProps {
  id?: string;
  value: string;
  onValueChange(value: string): void;
  /** Enter on a resolved title. Unresolved text never gets here. */
  onSubmit(selection: TitleGuessSelection): void;
  /** False when only the game's own button may submit. */
  submitOnEnter?: boolean;
  disabled?: boolean;
  placeholder?: string;
  ariaLabel: string;
  suggestionsLabel?: string;
  className?: string;
  minQueryLength?: number;
  suggestionLimit?: number;
  /** Search anime titles (default) or character names. */
  source?: SuggestionSource;
  debounceMs?: number;
  loadingText?: string;
  emptyText?: string;
  errorText?: string;
}

const LIST_MAX_HEIGHT = 288;
/** Three rows: with less room than this below, look above the field. */
const LIST_MIN_HEIGHT = 140;
/** Clears the sticky phone header when the list opens upwards. */
const HEADER_ALLOWANCE = 72;

/**
 * Fits the list into what is really visible. An on-screen keyboard shrinks
 * the visual viewport but not `dvh`, so CSS alone would put it underneath.
 */
function useListPlacement(
  inputRef: RefObject<HTMLInputElement | null>,
  open: boolean,
) {
  const [placement, setPlacement] = useState({
    above: false,
    maxHeight: LIST_MAX_HEIGHT,
  });
  useEffect(() => {
    if (!open) return;
    const viewport = window.visualViewport;
    const measure = () => {
      const input = inputRef.current;
      if (!input) return;
      const box = input.getBoundingClientRect();
      const top = viewport?.offsetTop ?? 0;
      const bottom = top + (viewport?.height ?? window.innerHeight);
      const spaceBelow = bottom - box.bottom - 16;
      const spaceAbove = box.top - top - HEADER_ALLOWANCE;
      const above = spaceBelow < LIST_MIN_HEIGHT && spaceAbove > spaceBelow;
      const maxHeight = Math.round(
        Math.min(
          LIST_MAX_HEIGHT,
          Math.max(LIST_MIN_HEIGHT, above ? spaceAbove : spaceBelow),
        ),
      );
      setPlacement((previous) =>
        previous.above === above && previous.maxHeight === maxHeight
          ? previous
          : { above, maxHeight },
      );
    };
    measure();
    viewport?.addEventListener("resize", measure);
    viewport?.addEventListener("scroll", measure);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, { passive: true });
    return () => {
      viewport?.removeEventListener("resize", measure);
      viewport?.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure);
    };
  }, [inputRef, open]);
  return placement;
}

export const TitleGuessField = forwardRef<
  TitleGuessFieldHandle,
  TitleGuessFieldProps
>(function TitleGuessField(
  {
    value,
    id,
    onValueChange,
    onSubmit,
    submitOnEnter = true,
    disabled = false,
    placeholder,
    ariaLabel,
    suggestionsLabel = "Title suggestions",
    className,
    // One letter is enough: "K" is a title, and only listed titles count.
    minQueryLength = 1,
    suggestionLimit = 8,
    source = "titles",
    debounceMs = 300,
    loadingText = "Searching…",
    emptyText = "No matches found",
    errorText = "Couldn't load suggestions",
  },
  ref,
) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  /** The suggestion last picked, so its id survives a re-search of its title. */
  const pickedRef = useRef<TitleSuggestion | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);

  const listboxId = `${useId()}-title-suggestions`;
  const trimmedValue = useMemo(() => value.trim(), [value]);

  const { suggestions, loading, error, pending, searchNow } =
    useTitleSuggestions(value, {
      debounceMs,
      source,
      limit: suggestionLimit,
      minLength: minQueryLength,
    });

  const closeMenu = useCallback(() => {
    setIsMenuOpen(false);
    setHighlightedIndex(-1);
  }, []);

  const findSelection = useCallback((): TitleGuessSelection | null => {
    if (!trimmedValue) {
      return null;
    }
    const normalized = trimmedValue.toLowerCase();
    const picked = pickedRef.current;
    if (picked && picked.title.trim().toLowerCase() === normalized) {
      return { value: trimmedValue, suggestionId: picked.id, resolved: true };
    }
    const canonical = suggestions.find(
      (item) => item.title.trim().toLowerCase() === normalized,
    );
    return {
      value: trimmedValue,
      suggestionId: canonical?.id,
      resolved: Boolean(canonical),
      ...(!canonical && error ? { searchUnavailable: true } : {}),
    };
  }, [error, suggestions, trimmedValue]);

  useImperativeHandle(
    ref,
    () => ({
      submit: () => {
        const selection = findSelection();
        if (selection) {
          closeMenu();
          // The caller may refuse this text; have the list ready for that.
          if (!selection.resolved && pending) searchNow();
        }
        return selection;
      },
      focus: () => {
        inputRef.current?.focus();
        if (!disabled) setIsMenuOpen(true);
      },
      close: closeMenu,
    }),
    [closeMenu, disabled, findSelection, pending, searchNow],
  );

  useEffect(() => {
    if (disabled) {
      closeMenu();
    }
  }, [closeMenu, disabled]);

  useEffect(() => {
    setHighlightedIndex(-1);
  }, [suggestions]);

  const suggestionsVisible =
    isMenuOpen && !disabled && trimmedValue.length >= minQueryLength;
  const searching = loading || (pending && suggestions.length === 0);
  const listVisible =
    suggestionsVisible && !searching && !error && suggestions.length > 0;
  const placement = useListPlacement(inputRef, suggestionsVisible);

  useEffect(() => {
    if (!listVisible || highlightedIndex < 0) return;
    listRef.current?.children[highlightedIndex]?.scrollIntoView?.({
      block: "nearest",
    });
  }, [highlightedIndex, listVisible]);

  const handleChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      onValueChange(event.target.value);
      setHighlightedIndex(-1);
      if (!disabled) {
        setIsMenuOpen(true);
      }
    },
    [disabled, onValueChange],
  );

  const handleFocus = useCallback(() => {
    if (!disabled) {
      setIsMenuOpen(true);
    }
  }, [disabled]);

  const handleBlur = useCallback(() => closeMenu(), [closeMenu]);

  const pickSuggestion = useCallback(
    (suggestion: TitleSuggestion) => {
      pickedRef.current = suggestion;
      onValueChange(suggestion.title.trim());
      closeMenu();
      inputRef.current?.focus();
    },
    [closeMenu, onValueChange],
  );

  /**
   * Enter never sends half-typed text: it submits a resolved title, or turns
   * the text into one by picking the highlighted or top suggestion.
   */
  const handleEnter = useCallback(() => {
    const highlighted = pending ? undefined : suggestions[highlightedIndex];
    if (highlighted) {
      pickSuggestion(highlighted);
      return;
    }
    const selection = findSelection();
    if (!selection) return;
    // A highlight on the previous text's list is a pick in the making.
    if (selection.resolved && highlightedIndex < 0) {
      if (submitOnEnter) onSubmit(selection);
      else closeMenu();
      return;
    }
    if (loading || pending || error) {
      setIsMenuOpen(true);
      searchNow();
      return;
    }
    if (suggestions[0]) pickSuggestion(suggestions[0]);
  }, [
    closeMenu,
    error,
    findSelection,
    highlightedIndex,
    loading,
    onSubmit,
    pending,
    pickSuggestion,
    searchNow,
    submitOnEnter,
    suggestions,
  ]);

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      // Enter that only confirms Japanese (IME) input is not an answer.
      if (disabled || event.nativeEvent.isComposing) return;
      if (event.key === "ArrowDown") {
        event.preventDefault();
        if (suggestions.length === 0) {
          setHighlightedIndex(-1);
          return;
        }
        setIsMenuOpen(true);
        setHighlightedIndex((prev) => {
          const next = prev + 1;
          return next >= suggestions.length ? 0 : next;
        });
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        if (suggestions.length === 0) {
          setHighlightedIndex(-1);
          return;
        }
        setIsMenuOpen(true);
        setHighlightedIndex((prev) =>
          prev <= 0 ? suggestions.length - 1 : prev - 1,
        );
      } else if (event.key === "Enter") {
        event.preventDefault();
        handleEnter();
      } else if (event.key === "Escape") {
        closeMenu();
      }
    },
    [closeMenu, disabled, handleEnter, suggestions],
  );

  return (
    <div className={className}>
      <div className="relative">
        <input
          ref={inputRef}
          id={id}
          className="w-full rounded-md border border-line-strong bg-ink px-4 py-3 text-base text-paper outline-none transition focus:border-signal-text focus:ring-2 focus:ring-signal/30 disabled:cursor-not-allowed disabled:opacity-70"
          placeholder={placeholder}
          value={value}
          onChange={handleChange}
          onFocus={handleFocus}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
          disabled={disabled}
          aria-label={ariaLabel}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={listVisible}
          aria-controls={listVisible ? listboxId : undefined}
          aria-activedescendant={
            listVisible && suggestions[highlightedIndex]
              ? `${listboxId}-option-${highlightedIndex}`
              : undefined
          }
          autoComplete="off"
        />
        {suggestionsVisible && (
          <div
            className={`absolute left-0 right-0 z-20 overflow-y-auto overscroll-contain rounded-md border border-line-strong bg-panel ${
              placement.above ? "bottom-full mb-2" : "top-full mt-2"
            }`}
            style={{ maxHeight: placement.maxHeight }}
          >
            {searching ? (
              <div role="status" className="px-4 py-3 text-sm text-muted">
                {loadingText}
              </div>
            ) : error ? (
              <div role="status" className="px-4 py-3 text-sm text-danger">
                {errorText}
              </div>
            ) : suggestions.length === 0 ? (
              <div role="status" className="px-4 py-3 text-sm text-muted">
                {emptyText}
              </div>
            ) : (
              <ul
                ref={listRef}
                role="listbox"
                id={listboxId}
                aria-label={suggestionsLabel}
                className="py-1"
              >
                {suggestions.map((suggestion, index) => {
                  const isActive = index === highlightedIndex;
                  return (
                    <li
                      key={suggestion.id}
                      id={`${listboxId}-option-${index}`}
                      role="option"
                      aria-selected={isActive}
                      // Keep focus in the input: a blur here would close the
                      // menu before the click lands and drop the selection.
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => {
                        if (disabled) return;
                        pickSuggestion(suggestion);
                      }}
                      // Not mouseenter: a list opening under a resting pointer
                      // must not steal Enter from the top suggestion.
                      onMouseMove={() => setHighlightedIndex(index)}
                    >
                      <div
                        className={`flex min-h-11 w-full items-center justify-between px-4 py-2 text-left text-sm transition ${
                          isActive
                            ? "bg-hover text-paper"
                            : "text-muted hover:bg-panel-raised"
                        }`}
                      >
                        <span className="min-w-0 break-words">
                          {suggestion.title}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
});
