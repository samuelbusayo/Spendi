import { ScrollView, Text, View, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors as c } from './theme';
import { Button } from './kit';

export function Landscape({scale=1}:{scale?:number}) {
  return <View pointerEvents="none" accessible={false} style={[StyleSheet.absoluteFill, {overflow:'hidden'}]}>
    <View style={{position:'absolute',right:'6%',bottom:95*scale,width:88*scale,height:88*scale,borderRadius:44*scale,backgroundColor:c.lime}}/>
    {[c.hillFar,c.hillMiddle,c.hillNear].map((backgroundColor,i)=>
      <View key={i} style={{position:'absolute',bottom:(-110-i*30)*scale,left:i===1?'15%':'-35%',width:'130%',height:260*scale,borderRadius:400,backgroundColor,transform:[{rotate:i===1?'-12deg':'10deg'}]}}/>)}
    {[5,11,92].map((left,i)=><View key={left} style={{position:'absolute',left:left+'%' as `${number}%`,bottom:(i===1?131:111)*scale,alignItems:'center'}}>
      <View style={{width:(i===1?26:18)*scale,height:(i===1?32:22)*scale,borderRadius:20,backgroundColor:'#287553'}}/>
      <View style={{width:3,height:15*scale,backgroundColor:c.ink}}/>
    </View>)}
  </View>;
}

export function Welcome({start,login}:{start:()=>void;login:()=>void}) {
  return <SafeAreaView style={{flex:1,backgroundColor:c.mist}}>
    <ScrollView contentContainerStyle={{flexGrow:1}}>
      <View style={{flexGrow:1,minHeight:355,justifyContent:'flex-end'}}>
        <Landscape/>
        <View style={{alignItems:'center',gap:12,padding:24,marginBottom:50}}>
          <Text style={[w.title,{fontSize:32}]}>spendi</Text>
          <Text style={w.note}>Private by default  ·  Works offline</Text>
        </View>
        <View style={{flexDirection:'row',justifyContent:'center',marginBottom:-16,paddingHorizontal:24}}>
          {['Income','Spending'].map((label,i)=><View key={label} style={[w.sheet,{transform:[{rotate:i?'6deg':'-6deg'}]}]}>
            <Text style={{fontWeight:'800',fontSize:18,color:c.ink}}>{label}</Text>
            <View style={{height:88,flexDirection:'row',alignItems:'flex-end',gap:5}}>
              {(i?[68,42,60,34,48,26]:[22,44,33,56,48,76]).map((height,j)=><View key={j} style={{height,flex:1,borderRadius:6,backgroundColor:i?'#87C39B':c.lime}}/>)}
            </View>
          </View>)}
        </View>
      </View>
      <View style={{backgroundColor:c.paper,padding:26,gap:14,borderTopLeftRadius:32,borderTopRightRadius:32}}>
        <Text style={[w.note,{fontWeight:'700',color:c.ink}]}>Welcome to Spendi</Text>
        <Text accessibilityRole="header" style={w.title}>Your money.{'\n'}One story.</Text>
        <Text style={[w.note,{marginBottom:10}]}>See what you earn, what you spend and where every naira goes.</Text>
        <Button label="Get started" style={{borderRadius:32}} onPress={start}/>
        <Button label="I already have an account" variant="secondary" style={{borderRadius:32}} onPress={login}/>
      </View>
    </ScrollView>
  </SafeAreaView>;
}

const w=StyleSheet.create({
  title:{fontSize:40,fontWeight:'900',letterSpacing:-1.6,textAlign:'center',color:c.ink},
  note:{fontSize:15,lineHeight:22,textAlign:'center',color:c.muted},
  sheet:{flex:1,maxWidth:190,backgroundColor:c.paper,padding:18,borderRadius:22,elevation:4,shadowColor:c.ink,shadowOpacity:0.1,shadowRadius:12},
});
