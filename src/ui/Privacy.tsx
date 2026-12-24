import {useState} from 'react';
import {Text} from 'react-native';
import {privacyPolicy} from '../privacy';
import {Button} from './kit';
import {styles} from './theme';

export function Privacy(){
  const [open,setOpen]=useState(false);
  return <>
    <Button variant="ghost" label={open?'Hide privacy policy':'Privacy policy'} onPress={()=>setOpen(!open)}/>
    {open&&<Text selectable style={styles.body}>{privacyPolicy}</Text>}
  </>;
}
