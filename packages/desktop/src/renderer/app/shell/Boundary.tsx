import { Component, lazy, memo, Suspense, useState, type ComponentType, type LazyExoticComponent, type ReactNode } from "react";
import { shellWords } from "../../i18n/shell.js";
import { useT } from "../../i18n/index.js";
import { Button, State } from "@cocoon/kit";

/** What breaks in one area stays in it: the others go on. */
class Boundary extends Component<{ failed: (again: () => void) => ReactNode; onAgain: () => void; children: ReactNode }, { broken: boolean }> {
  state = { broken: false };

  static getDerivedStateFromError() {
    return { broken: true };
  }

  again = () => {
    this.props.onAgain();
    this.setState({ broken: false });
  };

  render() {
    return this.state.broken ? this.props.failed(this.again) : this.props.children;
  }
}

function Failed({ again }: { again: () => void }) {
  const t = useT(shellWords);
  return (
    <div className="sh-centre">
      <State kind="failed" title={t("failedTitle")} line={t("failedLine")} acts={<Button onPress={again}>{t("again")}</Button>} />
    </div>
  );
}

function Loading() {
  const t = useT(shellWords);
  return (
    <div className="sh-centre sh-late">
      <State kind="wait" title={t("loading")} />
    </div>
  );
}

/**
 * One area, read when it is first shown. `lazy` remembers a failed read for ever, so a new one
 * is made when the person tries again.
 */
export function area<P extends object>(load: () => Promise<ComponentType<P>>): ComponentType<P> {
  const read = () => lazy(async () => ({ default: await load() }));
  let part: LazyExoticComponent<ComponentType<P>> = read();
  function Area(props: P) {
    const [, redraw] = useState(0);
    const Part = part as unknown as ComponentType<P>;
    return (
      <Boundary
        failed={(again) => <Failed again={again} />}
        onAgain={() => {
          part = read();
          redraw((n) => n + 1);
        }}
      >
        <Suspense fallback={<Loading />}>
          <Part {...props} />
        </Suspense>
      </Boundary>
    );
  }
  // An answer that comes word by word must not draw the whole work again.
  return memo(Area) as unknown as ComponentType<P>;
}

/** For what is asked from anywhere: when it breaks it is silent, the page under it stays. */
export function Quiet({ children }: { children: ReactNode }) {
  return (
    <Boundary failed={() => null} onAgain={() => undefined}>
      <Suspense fallback={null}>{children}</Suspense>
    </Boundary>
  );
}
