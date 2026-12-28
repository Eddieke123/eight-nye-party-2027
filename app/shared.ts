export const members=['小雨姐姐','飞机','宣齐','可','蔡子','雷子','冰冰','嘉翊']
export const categories=['吃喝','物资','游戏','其他']
export type Item={id:string,title:string,owner:string,note:string,category:string,photo:string,version:number,cents:number|null}
export type Vote={item:string,member:string,choice:number}
