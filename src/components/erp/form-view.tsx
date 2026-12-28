import { useId, useState, type ReactNode } from "react";
import { control, PageToolbar, SmartButton, ViewMessage, type Option, type ViewState } from "./record";

type FormProps = ViewState & {
  title: string;
  detail?: string;
  fullWidth?: boolean;
  primary?: ReactNode;
  secondary?: ReactNode;
  status?: ReactNode;
  smartButtons?: ReactNode;
  children: ReactNode;
  tabs?: readonly (Option & { content: ReactNode; shortcut?: { label: string; count: number } })[];
  related?: ReactNode;
  activity?: ReactNode;
  readOnly?: boolean;
};

export function FormView({ title, detail, fullWidth, primary, secondary, status, smartButtons, children,
  tabs = [], related, activity, readOnly, loading, error }: FormProps) {
  const [selected, setSelected] = useState<string>();
  const active = tabs.find(tab => tab.id === selected) ?? tabs[0];
  const prefix = useId();
  return <section className="min-w-0 space-y-3">
    <PageToolbar title={title}>
      {readOnly && <span className="text-sm text-muted">Read only</span>}
      {!loading && !readOnly && <>{primary}{secondary}</>}
      {status}
    </PageToolbar>
    {detail && <p className="text-sm text-muted">{detail}</p>}
    <ViewMessage loading={loading} error={error} />
    {!loading && <div className={activity ? "grid min-w-0 gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]" : ""}>
      <div className="min-w-0 space-y-4 rounded-lg border border-border bg-card p-3 sm:p-5">
        {(smartButtons || tabs.some(t => t.shortcut)) && <div className="flex flex-wrap justify-end gap-1">
          {smartButtons}
          {tabs.map(tab => tab.shortcut && <SmartButton key={tab.id} {...tab.shortcut} onClick={() => {
            setSelected(tab.id);
            document.getElementById(prefix + tab.id)?.focus();
          }} />)}
        </div>}
        <fieldset disabled={readOnly} className={fullWidth ? "min-w-0" : "grid min-w-0 gap-4 sm:grid-cols-2"}>{children}</fieldset>
        {active && <div>
          <div role="tablist" aria-label="Record sections" className="flex overflow-x-auto border-b border-border">
            {tabs.map((tab, index) => <button key={tab.id} type="button" role="tab"
              id={prefix + tab.id} aria-controls={prefix + "-panel-" + tab.id}
              aria-selected={active === tab} tabIndex={active === tab ? 0 : -1}
              className={control + " shrink-0 rounded-b-none aria-selected:border-blue-600 aria-selected:text-blue-700"}
              onClick={() => setSelected(tab.id)} onKeyDown={e => {
                const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 }[e.key];
                if (next === undefined) return;
                e.preventDefault();
                const target = tabs[(next + tabs.length) % tabs.length];
                setSelected(target.id);
                document.getElementById(prefix + target.id)?.focus();
              }}>{tab.label}</button>)}
          </div>
          {tabs.map(tab => <div key={tab.id} role="tabpanel" tabIndex={0} hidden={tab !== active}
            id={prefix + "-panel-" + tab.id} aria-labelledby={prefix + tab.id} className="overflow-auto pt-4">
            <fieldset disabled={readOnly} className="min-w-0">{tab.content}</fieldset>
          </div>)}
        </div>}
        {related && <fieldset disabled={readOnly} className="min-w-0 overflow-auto">{related}</fieldset>}
      </div>
      {activity && <aside className="min-w-0 p-3">{activity}</aside>}
    </div>}
  </section>;
}
