import { useEffect, useId, useMemo, useRef, useState } from "react";
import { searchFeatures, type SearchHit } from "../../registry/search";
import type { Feature, Section } from "../../types";
import { Icon } from "../common/Icon";
import "./ToolSearch.css";

interface ToolSearchProps {
  sections: Section[];
  onPick: (section: Section, feature: Feature) => void;
}

/** Busca em todos os módulos (título, descrição, código e nome do módulo). Ctrl+K foca o campo; Enter abre o resultado. */
export function ToolSearch({ sections, onPick }: ToolSearchProps) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();

  const hits = useMemo(() => searchFeatures(sections, query), [sections, query]);
  const showList = open && query.trim() !== "";

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const choose = (hit: SearchHit) => {
    setQuery("");
    setOpen(false);
    input.current?.blur();
    onPick(hit.section, hit.feature);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" && hits.length) {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i + 1) % hits.length);
    } else if (e.key === "ArrowUp" && hits.length) {
      e.preventDefault();
      setActive((i) => (i - 1 + hits.length) % hits.length);
    } else if (e.key === "Enter" && showList && hits[active]) {
      e.preventDefault();
      choose(hits[active]);
    } else if (e.key === "Escape" && query !== "") {
      // Primeiro Esc limpa a busca (e impede que o Esc global saia da tela).
      e.preventDefault();
      setQuery("");
      setOpen(false);
    }
  };

  return (
    <div className="tool-search" role="search">
      <Icon name="search" size={14} className="tool-search__icon" />
      <input
        ref={input}
        type="search"
        className="tool-search__input"
        placeholder="Buscar ferramenta, módulo ou comando…"
        aria-label="Buscar ferramenta, módulo ou comando"
        aria-keyshortcuts="Control+K"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-activedescendant={showList && hits[active] ? `${listId}-${active}` : undefined}
        aria-autocomplete="list"
        autoComplete="off"
        spellCheck={false}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
      />
      <kbd className="tool-search__kbd" aria-hidden="true">
        Ctrl K
      </kbd>

      {showList && (
        <ul id={listId} className="tool-search__list" role="listbox" aria-label="Resultados da busca">
          {hits.length === 0 ? (
            <li className="tool-search__empty" role="option" aria-selected="false" aria-disabled="true">
              Nenhuma ferramenta encontrada.
            </li>
          ) : (
            hits.map((hit, i) => (
              <li
                key={hit.feature.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                className={`tool-search__item${i === active ? " is-active" : ""}`}
                // mousedown (e não click) para o campo não perder o foco antes da escolha.
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(hit);
                }}
                onMouseEnter={() => setActive(i)}
              >
                <Icon name={hit.feature.icon} size={16} className="tool-search__item-icon" />
                <span className="tool-search__item-text">
                  <span className="tool-search__item-title">{hit.feature.title}</span>
                  <span className="tool-search__item-desc">{hit.feature.description}</span>
                </span>
                <span className="tool-search__item-where">{hit.section.label}</span>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
