import { redirect } from 'next/navigation';

// The wedding home page lives at /home; the bare address just forwards there.
export default function Root() {
  redirect('/home');
}
