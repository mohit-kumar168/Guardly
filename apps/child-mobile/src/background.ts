import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { synchronize } from './sync';

const task = 'guardly-device-sync';

TaskManager.defineTask(task, async () => {
  try {
    await synchronize();
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

export async function enableBackgroundSync() {
  if (await BackgroundTask.getStatusAsync() === BackgroundTask.BackgroundTaskStatus.Available &&
      !(await TaskManager.isTaskRegisteredAsync(task))) {
    await BackgroundTask.registerTaskAsync(task, { minimumInterval: 15 });
  }
}
