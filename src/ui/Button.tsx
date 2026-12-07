import clsx from 'clsx'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Link, type LinkProps } from 'react-router'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
export type ButtonSize = 'md' | 'lg' | 'xl'

const variants: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-accent-fg hover:brightness-110 active:brightness-95',
  secondary: 'bg-surface-2 text-fg border border-line hover:bg-line/60',
  ghost: 'bg-transparent text-fg hover:bg-surface-2',
  danger: 'bg-danger text-black hover:brightness-110',
}
const sizes: Record<ButtonSize, string> = {
  md: 'min-h-11 px-4 text-base gap-2',
  lg: 'min-h-14 px-5 text-lg gap-2',
  xl: 'min-h-20 px-6 text-2xl gap-3',
}

export function buttonClass(variant: ButtonVariant = 'primary', size: ButtonSize = 'md', block = false, className?: string) {
  return clsx(
    'inline-flex select-none items-center justify-center rounded-xl font-semibold transition disabled:pointer-events-none disabled:opacity-40',
    variants[variant],
    sizes[size],
    block && 'w-full',
    className,
  )
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  block?: boolean
  icon?: ReactNode
}

export function Button({ variant, size, block, icon, className, children, type = 'button', ...rest }: ButtonProps) {
  return (
    <button type={type} className={buttonClass(variant, size, block, className)} {...rest}>
      {icon}
      {children}
    </button>
  )
}

export interface LinkButtonProps extends LinkProps {
  variant?: ButtonVariant
  size?: ButtonSize
  block?: boolean
  icon?: ReactNode
}

/** A router Link styled as a Button. */
export function LinkButton({ variant, size, block, icon, className, children, ...rest }: LinkButtonProps) {
  return (
    <Link className={buttonClass(variant, size, block, typeof className === 'string' ? className : undefined)} {...rest}>
      {icon}
      {children}
    </Link>
  )
}
