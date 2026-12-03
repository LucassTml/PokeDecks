import {Slot} from '@radix-ui/react-slot';
import {cva} from 'class-variance-authority';
import type {ButtonHTMLAttributes} from 'react';
const style=cva('button',{variants:{variant:{primary:'primary',secondary:'secondary',ghost:'ghost'}},defaultVariants:{variant:'primary'}});
export function Button({asChild,variant,className='',...rest}:ButtonHTMLAttributes<HTMLButtonElement>&{asChild?:boolean;variant?:'primary'|'secondary'|'ghost'}){
 const Component=asChild?Slot:'button';return <Component className={style({variant,className})} {...rest}/>;
}

