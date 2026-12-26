import {AppState, Platform} from 'react-native';
import * as Background from 'expo-background-task';
import * as Tasks from 'expo-task-manager';
import {randomUUID} from 'expo-crypto';
import {SECRET_KEYS} from '../accounts/secretStore';
import {expoSecretStore as secrets} from '../accounts/expoSecretStore';
import {openLocalSession} from '../db/open';
import {lagosDate} from '../domain/validation';
import {SourceRepository} from '../sources/repository';
import {SourceSyncController} from '../sources/controller';
import {createDeviceAdapters} from '../sources/deviceAdapters';
import {Preferences} from '../settings/preferences';
import {defaultConfig} from '../insights/client';
import {aiRanker} from '../insights/classifyClient';
import {runOverlay} from './overlayRunner';

const task='spendi-gmail-review';
async function guestCards(){
  // Guests have no Gmail to check, but their own records can still raise a Home Screen card.
  const local=await openLocalSession();
  const id=await secrets.getItem(SECRET_KEYS.activeProfile);
  if(id&&id!==local.profileId)return;
  await runOverlay(local,local.profileId,await local.ledger.listTransactions(local.profileId));
}
async function activeProfile(){
  const id=await secrets.getItem(SECRET_KEYS.activeProfile);
  return id&&await secrets.getItem(SECRET_KEYS.onboarded)==='gmail-v2.'+id?id:null;
}

Tasks.defineTask(task,async()=>{
  try{
    const profileId=await activeProfile();
    if(AppState.currentState==='active')return Background.BackgroundTaskResult.Success;
    if(!profileId){await guestCards();return Background.BackgroundTaskResult.Success}
    const local=await openLocalSession();
    const mailbox=await secrets.getItem('spendi.google.email.'+profileId);
    const adapters=createDeviceAdapters(local,profileId,mailbox??undefined);
    const controller=new SourceSyncController({profileId,repo:new SourceRepository(local.db,randomUUID),getAdapter:kind=>adapters[kind]});
    if((await controller.view('gmail')).enabled)await controller.sync('gmail');
    if(await activeProfile()!==profileId)return Background.BackgroundTaskResult.Success;
    const prefs=await new Preferences(local.db).get<{aiSort?:boolean}>(profileId,'journey',{});
    await local.ledger.classifyOlderGmail(profileId,prefs.aiSort?aiRanker(defaultConfig()):null);
    const rows=await local.ledger.listTransactions(profileId);
    await local.notifications.run(profileId,lagosDate(),[],rows,{background:true,overlay:()=>runOverlay(local,profileId,rows)});
    return Background.BackgroundTaskResult.Success;
  }catch{return Background.BackgroundTaskResult.Failed}
});

export async function scheduleMailReview(){
  if(Platform.OS==='android'&&!await Tasks.isTaskRegisteredAsync(task))
    await Background.registerTaskAsync(task,{minimumInterval:15});
}
