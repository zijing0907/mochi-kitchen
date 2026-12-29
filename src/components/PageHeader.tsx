export function PageHeader({ title }: { title: string }) {
  return (
    <header className="sticky top-0 z-20 flex h-12 items-center justify-center bg-card print:hidden">
      <h1 className="text-base font-bold">{title}</h1>
    </header>
  );
}
