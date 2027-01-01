import { useEffect, useId, useRef, useState } from 'react'
import {
  Button, CounterBadge, Field, Input, Menu, MenuItemRadio, MenuList, MenuPopover, MenuTrigger, Popover, PopoverSurface,
  PopoverTrigger, Select,
} from '@fluentui/react-components'
import { ArrowSort20Regular, Dismiss16Regular, Filter20Regular, Search16Regular, Search20Regular } from '@fluentui/react-icons'
import { useT } from '../../lib/i18n.js'
import { PRIORITIES, SCHEDULING, SEARCH_LIMIT, SORTS, SOURCES, VIEWS } from './taskView.js'

// Below the button, end-aligned, kept 8px inside the window on narrow screens.
const POSITIONING = { position: 'below', align: 'end', overflowBoundaryPadding: 8 }

// The filters behind the Filters button; the badge counts the ones in use.
const ADVANCED = ['source', 'priority', 'scheduling', 'caseId']

// The list's heading and its compact toolbar (§7, refined 31 Dec 2026): a search field opened from its button, the
// filters in a popover and the sort order in a menu. Scheduling and sort describe active tasks only; history is newest
// first, so they are not offered there.
export default function TaskToolbar({ view, count, filters, sort, cases, filtered, filtersOpen, onFiltersOpen, onFilter, onSort, onView, onClear }) {
  const t = useT()
  const searchId = useId()
  const searchButton = useRef(null)
  const searchInput = useRef(null)
  const [searching, setSearching] = useState(false)
  const showSearch = searching || filters.q !== ''
  const applied = ADVANCED.filter((key) => filters[key]).length

  useEffect(() => {
    if (searching) searchInput.current?.focus()
  }, [searching])

  const closeSearch = () => {
    onFilter('q', '')
    setSearching(false)
    searchButton.current?.focus()
  }
  const choose = (key, label, options) => (
    <Field label={label} size="small">
      <Select size="small" value={filters[key]} onChange={(_, data) => onFilter(key, data.value)}>
        <option value="">{t('tasks.filter.all')}</option>
        {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </Select>
    </Field>
  )

  return (
    <div className="my-tasks-toolbar">
      <div className="my-tasks-toolbar-title">
        <h2 className="my-tasks-list-title">{t('tasks.heading.' + view)}</h2>
        <span className="my-tasks-count" aria-live="polite">{count}</span>
      </div>
      {showSearch && (
        <Input ref={searchInput} id={searchId} className="my-tasks-search" type="search" value={filters.q} maxLength={SEARCH_LIMIT}
          aria-label={t('tasks.search')} placeholder={t('tasks.search.placeholder')} contentBefore={<Search16Regular />}
          contentAfter={filters.q ? (
            <Button appearance="transparent" size="small" icon={<Dismiss16Regular />} aria-label={t('tasks.search.clear')}
              onClick={() => { onFilter('q', ''); searchInput.current?.focus() }} />
          ) : null}
          onChange={(_, data) => onFilter('q', data.value)}
          onKeyDown={(event) => { if (event.key === 'Escape') closeSearch() }}
          onBlur={(event) => { if (!filters.q && event.relatedTarget !== searchButton.current) setSearching(false) }} />
      )}
      <div className="my-tasks-tools">
        <Button ref={searchButton} icon={<Search20Regular />} aria-label={t('tasks.search')} aria-expanded={showSearch}
          aria-controls={showSearch ? searchId : undefined}
          onClick={() => (showSearch && !filters.q ? setSearching(false) : setSearching(true))} />
        <Popover open={filtersOpen} onOpenChange={(_, data) => onFiltersOpen(data.open)} positioning={POSITIONING} trapFocus>
          <PopoverTrigger disableButtonEnhancement>
            <Button className="my-tasks-filters-button" icon={<Filter20Regular />}
              aria-label={applied ? t('tasks.filters.applied', { n: applied }) : t('tasks.filters')}>
              <span className="my-tasks-tool-label">{t('tasks.filters')}</span>
              {applied > 0 && <CounterBadge className="my-tasks-filters-count" count={applied} size="small" />}
            </Button>
          </PopoverTrigger>
          <PopoverSurface className="my-tasks-filters-surface" aria-label={t('tasks.filters')}>
            <div className="my-tasks-filters">
              <Field label={t('tasks.filter.show')} size="small">
                <Select size="small" value={view} onChange={(_, data) => onView(data.value)}>
                  {VIEWS.map((value) => <option key={value} value={value}>{t('tasks.view.' + value)}</option>)}
                </Select>
              </Field>
              {choose('source', t('tasks.filter.source'), SOURCES.map((value) => [value, t('tasks.source.' + value)]))}
              {choose('priority', t('tasks.filter.priority'),
                [...PRIORITIES.map((value) => [value, t('tasks.priority.' + value)]), ['none', t('tasks.priority.none')]])}
              {view === 'active' && choose('scheduling', t('tasks.filter.scheduling'), SCHEDULING.map((value) => [value, t('tasks.scheduling.' + value)]))}
              {cases.length > 0 && choose('caseId', t('tasks.filter.case'), cases.map(({ id, number, title }) => [id, number + ' · ' + title]))}
            </div>
            <div className="my-tasks-filters-actions">
              <Button size="small" disabled={!filtered} onClick={onClear}>{t('tasks.filters.clear')}</Button>
            </div>
          </PopoverSurface>
        </Popover>
        {view === 'active' && (
          <Menu positioning={POSITIONING} checkedValues={{ sort: [sort] }} onCheckedValueChange={(_, data) => onSort(data.checkedItems[0])}>
            <MenuTrigger disableButtonEnhancement>
              <Button className="my-tasks-sort-button" icon={<ArrowSort20Regular />} aria-label={t('tasks.sort.label', { sort: t('tasks.sort.' + sort) })}>
                <span className="my-tasks-tool-label">{t('tasks.filter.sort')}</span>
              </Button>
            </MenuTrigger>
            <MenuPopover>
              <MenuList>
                {SORTS.map((value) => <MenuItemRadio key={value} name="sort" value={value}>{t('tasks.sort.' + value)}</MenuItemRadio>)}
              </MenuList>
            </MenuPopover>
          </Menu>
        )}
      </div>
    </div>
  )
}
