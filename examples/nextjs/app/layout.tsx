import { Spotnote } from '@fonchaves/spotnote';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <Spotnote locale="en" build={process.env.NEXT_PUBLIC_APP_BUILD} />
      </body>
    </html>
  );
}
