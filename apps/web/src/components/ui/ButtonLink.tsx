import { Link } from 'react-router-dom';
import type { LinkProps } from 'react-router-dom';
import { buttonClass } from './buttonStyles';
import type { ButtonSize, ButtonVariant } from './buttonStyles';

export interface ButtonLinkProps extends LinkProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

/** Tautan navigasi yang tampil persis seperti Button (bentuk, tinggi, dan warna sama). */
export function ButtonLink({
  variant = 'secondary',
  size = 'md',
  className,
  ...rest
}: ButtonLinkProps) {
  return <Link className={buttonClass(variant, size, className)} {...rest} />;
}
